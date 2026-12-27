-- P5 cover, fix rounds (orchestration/reports/P5-round2-access-review.md: M-2, L-2, L-3, N-1). QUESTIONS.md Q-19, docs/04 §7.
--
--   A  access.places answers for many people, on one day or several, who leads each of them, or that nobody does. It can also
--      answer as it was before some rows were changed. 20261227080000 asked for one person at a time.
--   B  When a change by somebody in HR takes away what made a person led (a Team Lead who is here, a stand-in, any Team Lead
--      at all), private.place_emptied keeps the person, who did it and the days on which it is missing for that reason.
--   C  That HR person does not decide the person's access requests on those days. Another HR person or the Business Head does.
--      The page says why.
--   D  Whoever covers for somebody in HR decides no access request.
--   E  When HR decides in place of a Team Lead, the Team Lead and every Business Head are told, and what the Team Lead was
--      asked stays open for them.
--   F  Access requests are read by sets that are worked out once per statement, not by a function per row.

-- =====================================================================================================
-- A. Who leads each of them on a day
-- =====================================================================================================
-- For each person and day:
--   is_here    a Team Lead of theirs is here
--   covered    one of them has a stand-in who may decide this person's requests, needed today or not (never for leave)
--   has_team   one of them has access
--   is_empty   there should be a Team Lead, and none is here or covered (or an Employee's department has nobody who leads it)
--   lead       who decides: the first who is here or covered
-- p_table, p_ids, p_old: as it was before these rows of that table were changed: p_old holds them, those without were not there.
create function access.places_on(p_people uuid[], p_what text, p_days date[], p_table text default null, p_ids uuid[] default null, p_old jsonb default null)
  returns table (person_id uuid, day date, lead uuid, is_empty boolean, is_here boolean, covered boolean, has_team boolean, leads uuid[])
  language sql stable security definer set search_path = public, pg_temp as $$
  with x as materialized (
    select p.id, p.role, p.department_id, p.manager_id from public.people p
    where p.id = any (p_people) and not (p_table is not distinct from 'people' and p.id = any (p_ids))
    union all
    select o.id, o.role, o.department_id, o.manager_id
    from jsonb_to_recordset(case when p_table = 'people' then p_old end) as o (id uuid, role public.app_role, department_id uuid, manager_id uuid)
    where o.id = any (p_people)
  ), dept as materialized (
    select d.id, d.lead_person_id as lead_id from public.departments d
    where d.id in (select x.department_id from x) and not (p_table is not distinct from 'departments' and d.id = any (p_ids))
    union all
    select o.id, o.lead_person_id
    from jsonb_to_recordset(case when p_table = 'departments' then p_old end) as o (id uuid, lead_person_id uuid)
  ), cand as materialized (  -- a leave goes to the manager; an access request to the department's Team Lead, then a manager who is one
    select x.id as person_id, 1 as n, dept.lead_id from x join dept on dept.id = x.department_id where p_what = 'access' and dept.lead_id is not null
    union all
    select x.id, 2, x.manager_id from x where x.manager_id is not null
  ), dl as materialized (
    select c.from_person_id as from_id, c.to_person_id as to_id, c.starts_on, c.ends_on, coalesce(c.covers, '{}'::text[]) as covers
    from public.delegations c
    where p_what = 'access' and c.from_person_id in (select cand.lead_id from cand union all select x.id from x)
      and not (p_table is not distinct from 'delegations' and c.id = any (p_ids))
    union all
    select o.from_person_id, o.to_person_id, o.starts_on, o.ends_on, coalesce(o.covers, '{}'::text[])
    from jsonb_to_recordset(case when p_table = 'delegations' and p_what = 'access' then p_old end)
      as o (from_person_id uuid, to_person_id uuid, starts_on date, ends_on date, covers text[])
  ), folk as materialized (  -- everybody who could be in the place, or stand in for it
    select f.id, f.role, f.employment_status = 'on_leave' as long_leave, case when f.employment_status = 'exited' then '-infinity'::date else coalesce(f.exit_on, 'infinity'::date) end as last_day
    from (select p.id, p.role, p.employment_status, p.exit_on from public.people p
          where p.id in (select cand.lead_id from cand union select dept.lead_id from dept union select dl.to_id from dl)
            and not (p_table is not distinct from 'people' and p.id = any (p_ids))
          union all
          select o.id, o.role, o.employment_status, o.exit_on
          from jsonb_to_recordset(case when p_table = 'people' then p_old end)
            as o (id uuid, role public.app_role, employment_status public.employment_status, exit_on date)) f
  ), off as materialized (
    select l.person_id, l.from_date, l.to_date from public.leave_requests l
    where l.status = 'approved' and l.person_id in (select cand.lead_id from cand)
      and not (p_table is not distinct from 'leave_requests' and l.id = any (p_ids))
    union all
    select o.person_id, o.from_date, o.to_date
    from jsonb_to_recordset(case when p_table = 'leave_requests' then p_old end) as o (person_id uuid, status text, from_date date, to_date date)
    where o.status = 'approved'
  ), days as (
    select distinct u.day from unnest(p_days) u(day)
  ), st as materialized (
    select f.id, d.day, f.role = 'team_lead' as is_lead, f.last_day >= d.day as has_access,
           f.long_leave or exists (select 1 from off where off.person_id = f.id and d.day between off.from_date and off.to_date) as away
    from folk f cross join days d where f.id in (select cand.lead_id from cand union select dept.lead_id from dept)
  ), covers as materialized (
    select distinct s.from_id as lead_id, d.day, s.to_id, t.role in ('founder', 'business_head') as top
    from days d join dl s on d.day between s.starts_on and s.ends_on and 'approvals' = any (s.covers) and s.to_id <> s.from_id
    join folk t on t.id = s.to_id and t.role <> 'portal_admin' and t.last_day >= d.day
  ), seen as materialized (
    select c.person_id, c.n, c.lead_id, st.day, st.has_access, st.has_access and not st.away as here,
           st.has_access and exists (
             select 1 from covers s where s.lead_id = c.lead_id and s.day = st.day and s.to_id <> c.person_id
               -- not somebody the person has chosen themself (public.can_decide_request_of)
               and (s.top or not exists (select 1 from dl o where o.from_id = c.person_id and o.to_id = s.to_id and st.day between o.starts_on and o.ends_on))) as stands
    from cand c join st on st.id = c.lead_id and st.is_lead
  ), sums as materialized (
    select s.person_id, s.day, bool_or(s.here) as here, bool_or(s.stands) as stands, bool_or(s.has_access) as team,
           array_agg(s.lead_id order by s.n) as leads, (array_agg(s.lead_id order by s.n) filter (where s.here or s.stands))[1] as lead
    from seen s group by s.person_id, s.day
  )
  select x.id, d.day, case when r.has_lead then s.lead end,
         r.has_lead and x.role <> 'hr' and s.lead is null
           and (s.person_id is not null
                or (x.role = 'employee' and not exists (select 1 from dept join st on st.id = dept.lead_id and st.day = d.day where dept.id = x.department_id and st.has_access))),
         r.has_lead and coalesce(s.here, false), r.has_lead and coalesce(s.stands, false), r.has_lead and coalesce(s.team, false), coalesce(s.leads, '{}')
  from x cross join days d cross join lateral (select x.role <> all (access.managing_roles()) as has_lead) r
  left join sums s on s.person_id = x.id and s.day = d.day;
$$;
comment on function access.places_on(uuid[], text, date[], text, uuid[], jsonb) is
  'P5 cover (Q-19): for each of these people and days, the Team Lead who decides their access requests or leave (themself or through a stand-in), or is_empty when there should be one and nobody is there. With the last three arguments: as it was before those rows changed.';

create function access.places(p_people uuid[], p_what text) returns table (person_id uuid, lead uuid, is_empty boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.person_id, p.lead, p.is_empty from access.places_on(p_people, p_what, array[private.today()]) p;
$$;
comment on function access.places(uuid[], text) is 'P5 cover: access.places_on for today.';

create or replace function access.lead_place(p_person uuid, p_what text, out lead uuid, out is_empty boolean)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_what is null or p_what not in ('access', 'leave') then
    raise exception 'access.lead_place: access or leave, not %', p_what;
  end if;
  select p.lead, p.is_empty into lead_place.lead, lead_place.is_empty from access.places(array[p_person], p_what) p;
  is_empty := coalesce(is_empty, false);
end $$;

-- =====================================================================================================
-- B. Who took it away
-- =====================================================================================================
create table private.place_emptied (
  person_id uuid not null references public.people (id),
  by_person uuid not null references public.people (id),
  what text not null check (what in ('is_here', 'covered', 'has_team', 'place')),
  days datemultirange not null,
  primary key (person_id, by_person, what)
);
create index on private.place_emptied (by_person);
alter table private.place_emptied enable row level security;
revoke all on private.place_emptied from public, anon, authenticated, service_role;
comment on table private.place_emptied is
  'P5 cover (Q-19): this HR person''s own change took away what made this person led (a Team Lead who is here, a stand-in, any Team Lead, or the place as a whole), and the days on which it is missing since. A day goes again when it is back, whoever brings it back. Written by the triggers of private.note_empty_places; nobody signed in reads it.';

-- Whose idea approved leave of a Team Lead was, for each day of it: nobody in HR when the Team Lead asked for that day
-- themself, or the Business Head or the Founder decided; else whoever in HR filed it, moved it or approved it.
create function access.leave_ideas(p_leaves uuid[]) returns table (lead_id uuid, day_from date, day_to date, asked_from date, asked_to date, by_people uuid[])
  language sql stable security definer set search_path = public, pg_temp as $$
  select l.person_id, l.from_date, l.to_date, a.asked_from, a.asked_to, h.ids
  from public.leave_requests l
  left join public.people dec on dec.id = l.decided_by
  -- The dates changed by somebody else after the person last wrote them: what the first of these found there.
  left join lateral (
    select g.actor_id, (g.before ->> 'from_date')::date as from_date, (g.before ->> 'to_date')::date as to_date
    from public.audit_log g
    where g.table_name = 'leave_requests' and g.record_id = l.id and g.action = 'update' and g.actor_id is distinct from l.person_id
      and (g.before ->> 'from_date', g.before ->> 'to_date') is distinct from (g.after ->> 'from_date', g.after ->> 'to_date')
      and not exists (select 1 from public.audit_log t where t.table_name = 'leave_requests' and t.record_id = l.id and t.action = 'update'
                        and t.actor_id = l.person_id and t.id > g.id
                        and (t.before ->> 'from_date', t.before ->> 'to_date') is distinct from (t.after ->> 'from_date', t.after ->> 'to_date'))
    order by g.id limit 1) m on true
  cross join lateral (select case when l.created_by = l.person_id then coalesce(m.from_date, l.from_date) end as asked_from,
                             case when l.created_by = l.person_id then coalesce(m.to_date, l.to_date) end as asked_to) a
  cross join lateral (
    select coalesce(array_agg(p.id), '{}') as ids from public.people p
    where p.role = 'hr' and p.id <> l.person_id
      and (p.id in (l.decided_by, l.created_by)
           or exists (select 1 from public.audit_log g
                      where g.table_name = 'leave_requests' and g.record_id = l.id and g.action = 'update' and g.actor_id = p.id
                        and (g.before ->> 'from_date', g.before ->> 'to_date') is distinct from (g.after ->> 'from_date', g.after ->> 'to_date')))) h
  where l.id = any (p_leaves) and l.status = 'approved' and coalesce(dec.role not in ('founder', 'business_head'), true) and cardinality(h.ids) > 0;
$$;
comment on function access.leave_ideas(uuid[]) is
  'P5 cover: approved leave that is the idea of somebody in HR: the days the person had asked for themself (these are not), and who in HR filed, moved or approved it. Leave the Business Head or the Founder approved is nobody''s idea in HR.';

-- The people these Team Leads lead, or could.
create function access.led_by(p_leads uuid[]) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select p.id from public.people p
  where p.manager_id = any (p_leads) or p.department_id in (select d.id from public.departments d where d.lead_person_id = any (p_leads));
$$;

-- After every statement that changed one of the four tables: for the people it concerns, what was there before it and is not
-- now, today and on every later day on which something begins or ends. So what an act does tomorrow (an exit date, leave or a
-- cover that begins or ends) is kept with the act, and a hand-over or an import is one question for everybody in it.
create function private.note_empty_places() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_ids uuid[];
  v_old jsonb := '[]';
  v_new jsonb;
  v_leads uuid[];
  v_people uuid[];
  v_days date[];
  v_actor uuid;
begin
  if tg_op = 'INSERT' then
    select array_agg(n.id), jsonb_agg(to_jsonb(n)) into v_ids, v_new from new_rows n;
  else
    select array_agg(n.id), jsonb_agg(to_jsonb(o)), jsonb_agg(to_jsonb(n)) into v_ids, v_old, v_new
    from old_rows o join new_rows n on n.id = o.id
    where exists (select 1 from unnest(tg_argv) f where to_jsonb(o) -> f is distinct from to_jsonb(n) -> f);
  end if;
  if v_ids is null then
    return null;
  end if;

  if tg_table_name = 'people' then
    v_leads := v_ids || array(select distinct d.from_person_id from public.delegations d where d.to_person_id = any (v_ids) and d.ends_on >= private.today());
    v_people := v_ids || array(select access.led_by(v_leads));
  elsif tg_table_name = 'departments' then
    v_people := array(select p.id from public.people p where p.department_id = any (v_ids));
  else
    v_leads := array(select distinct (r ->> case tg_table_name when 'delegations' then 'from_person_id' else 'person_id' end)::uuid from jsonb_array_elements(v_old || v_new) r);
    v_people := case when tg_table_name = 'delegations' then v_leads else '{}' end || array(select access.led_by(v_leads));
  end if;
  v_people := array(select distinct u from unnest(v_people) u);
  if cardinality(v_people) = 0 then
    return null;
  end if;

  select me.id into v_actor from private.me() me where me.role = 'hr' and tg_table_name <> 'leave_requests';
  -- Nobody in HR had a part in it, and nothing is kept for these people that could be over now.
  if v_actor is null and not exists (select 1 from private.place_emptied e where e.person_id = any (v_people))
     and not (tg_table_name = 'leave_requests' and exists (select 1 from access.leave_ideas(v_ids))) then
    return null;
  end if;

  -- The days on which something begins or ends, for their leads, those who stand in, and themselves.
  with old_people as (
    select o.id, o.department_id, o.manager_id, o.exit_on from jsonb_to_recordset(case when tg_table_name = 'people' then v_old end) as o (id uuid, department_id uuid, manager_id uuid, exit_on date)
  ), l as (
    select p.manager_id as id from public.people p where p.id = any (v_people)
    union select d.lead_person_id from public.departments d where d.id in (select p.department_id from public.people p where p.id = any (v_people) union select o.department_id from old_people o)
    union select o.manager_id from old_people o
    union select (r ->> 'lead_person_id')::uuid from jsonb_array_elements(case when tg_table_name = 'departments' then v_old end) r
  ), c as (
    select d.to_person_id, d.starts_on, d.ends_on from public.delegations d where d.from_person_id = any (v_people) or d.from_person_id in (select l.id from l)
    union all
    select o.to_person_id, o.starts_on, o.ends_on from jsonb_to_recordset(case when tg_table_name = 'delegations' then v_old end) as o (to_person_id uuid, starts_on date, ends_on date)
  ), f as (
    select q.from_date, q.to_date from public.leave_requests q where q.status = 'approved' and q.person_id in (select l.id from l)
    union all
    select o.from_date, o.to_date from jsonb_to_recordset(case when tg_table_name = 'leave_requests' then v_old end) as o (from_date date, to_date date)
  )
  select array_agg(distinct u.day) into v_days from (
    select private.today() as day
    union all select c.starts_on from c union all select c.ends_on + 1 from c
    union all select f.from_date from f union all select f.to_date + 1 from f
    union all select i.asked_from from access.leave_ideas(case when tg_table_name = 'leave_requests' then v_ids end) i
    union all select i.asked_to + 1 from access.leave_ideas(case when tg_table_name = 'leave_requests' then v_ids end) i
    union all select p.exit_on + 1 from public.people p where p.id in (select l.id from l union select c.to_person_id from c)
    union all select o.exit_on + 1 from old_people o) u
  where u.day >= private.today() and u.day < 'infinity';

  with b as materialized (
    select * from access.places_on(v_people, 'access', v_days, tg_table_name, v_ids, v_old)
  ), a as materialized (
    select n.*, daterange(n.day, lead(n.day) over (partition by n.person_id order by n.day)) as span from access.places_on(v_people, 'access', v_days) n
  ), was as materialized (  -- one row for each person, stretch of days and thing that can be missing
    select a.person_id, a.day, a.span, a.leads, k.what,
           case k.what when 'is_here' then a.is_here when 'covered' then a.covered when 'has_team' then a.has_team else not a.is_empty end as is_there,
           coalesce(case k.what when 'is_here' then b.is_here when 'has_team' then b.has_team when 'place' then not b.is_empty
                                -- Another Team Lead without a stand-in is no cover that was taken away; the place says it if it is empty.
                                else b.covered and b.leads = a.leads end, false) as was_there
    from a cross join (values ('is_here'), ('covered'), ('has_team'), ('place')) k(what)
    left join b on b.person_id = a.person_id and b.day = a.day
  ), back as (
    select w.person_id, w.what, range_agg(w.span) as days from was w where w.is_there group by 1, 2
  ), gone as (
    delete from private.place_emptied e using back where e.person_id = back.person_id and e.what = back.what and e.days <@ back.days
  ), less as (
    update private.place_emptied e set days = e.days - back.days from back
    where e.person_id = back.person_id and e.what = back.what and e.days && back.days and not e.days <@ back.days
  )
  select coalesce(jsonb_agg(to_jsonb(t)), '[]') into v_new from (
    select w.person_id, i.by_person, w.what, range_agg(w.span) as days
    from was w
    cross join lateral (
      select v_actor as by_person where v_actor is not null and v_actor <> w.person_id
      union
      select h from access.leave_ideas(case when tg_table_name = 'leave_requests' then v_ids end) j cross join unnest(j.by_people) h
      where j.lead_id = any (w.leads) and w.day between j.day_from and j.day_to and coalesce(w.day not between j.asked_from and j.asked_to, true)) i
    where w.was_there and not w.is_there and w.person_id <> i.by_person
    group by 1, 2, 3) t;
  insert into private.place_emptied as e (person_id, by_person, what, days)
  select t.person_id, t.by_person, t.what, t.days from jsonb_to_recordset(v_new) as t (person_id uuid, by_person uuid, what text, days datemultirange)
  on conflict (person_id, by_person, what) do update set days = e.days + excluded.days;
  return null;
end $$;
comment on function private.note_empty_places() is
  'P5 cover (Q-19): keeps private.place_emptied after each statement on people, departments, delegations and leave_requests; the arguments of the trigger are the fields that count.';
revoke all on function private.note_empty_places() from public, anon, authenticated, service_role;
create trigger people_76_places after update on public.people referencing old table as old_rows new table as new_rows
  for each statement execute function private.note_empty_places('role', 'department_id', 'manager_id', 'employment_status', 'exit_on');
create trigger departments_76_places after update on public.departments referencing old table as old_rows new table as new_rows
  for each statement execute function private.note_empty_places('lead_person_id');
create trigger delegations_76_places after update on public.delegations referencing old table as old_rows new table as new_rows
  for each statement execute function private.note_empty_places('from_person_id', 'to_person_id', 'starts_on', 'ends_on', 'covers');
create trigger delegations_77_places after insert on public.delegations referencing new table as new_rows
  for each statement execute function private.note_empty_places();
create trigger leave_requests_76_places after update on public.leave_requests referencing old table as old_rows new table as new_rows
  for each statement execute function private.note_empty_places('status', 'from_date', 'to_date');
create trigger leave_requests_77_places after insert on public.leave_requests referencing new table as new_rows
  for each statement execute function private.note_empty_places();

-- =====================================================================================================
-- C. Not whoever made the place empty
-- =====================================================================================================
create function access.emptied_by(p_people uuid[], p_by uuid) returns setof uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select distinct e.person_id from private.place_emptied e where e.person_id = any (p_people) and e.by_person = p_by and e.days @> private.today();
$$;
comment on function access.emptied_by(uuid[], uuid) is
  'P5 cover: those of these people for whom this person''s own change took away today''s Team Lead or stand-in. It counts only while the place is empty (access.places), which whoever asks has seen first.';

create or replace function private.hr_covers_access_of(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select me.role = 'hr' and public.can_decide_request_of(p_person_id)
                          and (access.lead_place(p_person_id, 'access')).is_empty
                          and not exists (select 1 from access.emptied_by(array[p_person_id], me.id)) from private.me() me), false);
$$;
comment on function private.hr_covers_access_of(uuid) is
  'P5 cover (Q-19): the caller is HR and the place of this person''s Team Lead is empty today, not through the caller''s own act. Never for somebody in HR, nor for whoever chose the caller to cover for them.';

-- The same for everybody, once per statement. It does not ask access_requests who asks: a set in a policy never reads the
-- policy's own table (rls/90_perf).
create function access.hr_people() returns table (person_id uuid, held_back boolean)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v uuid[];
  v_own uuid[];
begin
  if public.my_role() is distinct from 'hr' then
    return;
  end if;
  v := array(select p.id from public.people p where p.role <> 'hr' and p.role <> all (access.managing_roles()));
  v := array(select n.person_id from access.places(v, 'access') n where n.is_empty and not access.chosen_by(n.person_id, me));
  v_own := array(select access.emptied_by(v, me));
  return query select p, p = any (v_own) from unnest(v) p;
end $$;
comment on function access.hr_people() is
  'P5 cover: for the caller in HR, the people who are without a Team Lead today; held_back when that is the caller''s own doing.';

create or replace function access.asked_of(p_person uuid, p_what text) returns uuid[]
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  r record;
  v_place record;
  v uuid[];
begin
  select p.id, p.role, p.manager_id, m.role as manager_role,
         coalesce(auth_hooks.person_has_access(m.id) and m.id <> p.id and not access.chosen_by(p.id, m.id)
                  and not (p.role = 'hr' and m.role = 'hr'), false) as manager_decides
    into r from public.people p left join public.people m on m.id = p.manager_id where p.id = p_person;
  if not found then
    return '{}';
  end if;
  select * into v_place from access.lead_place(p_person, p_what);
  if v_place.is_empty then
    v := access.role_holders('business_head', r.id)
         || array(select h from unnest(access.role_holders('hr', r.id)) h
                  where p_what <> 'access' or not exists (select 1 from access.emptied_by(array[r.id], h)));
    -- Somebody without a login yet is told nothing (threads.notify) and cannot decide: with nobody else, the Founder too.
    if not exists (select 1 from public.people p where p.id = any (v) and p.auth_user_id is not null) then
      v := v || access.role_holders('founder', r.id);
    end if;
    if r.manager_decides and r.manager_role <> 'team_lead' then
      v := r.manager_id || v;
    end if;
  elsif p_what = 'access' then
    v := array[access.approver_of(p_person)];
  elsif r.manager_decides then
    v := array[r.manager_id];
  elsif r.role <> 'hr' then
    v := access.role_holders('hr', r.id);
  else
    v := coalesce(nullif(array_remove(array[access.next_in_line(r.id)], null), '{}'),
                  nullif(access.role_holders('business_head', r.id), '{}'), access.role_holders('founder', r.id));
  end if;
  return array(select distinct x from unnest(v) x where x is not null order by x);
end $$;

create function access.approvers(p_people uuid[]) returns table (person_id uuid, approver uuid, is_empty boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select n.person_id,
         case when n.lead is not null then n.lead
              when n.is_empty then coalesce(
                (select m.id from public.people p join public.people m on m.id = p.manager_id and m.id <> p.id
                 where p.id = n.person_id and m.role <> 'team_lead' and auth_hooks.person_has_access(m.id)),
                (access.role_holders('business_head', n.person_id))[1],
                (select h from unnest(access.role_holders('hr', n.person_id)) with ordinality u(h, i)
                 where not exists (select 1 from access.emptied_by(array[n.person_id], h)) order by i limit 1),
                (access.role_holders('founder', n.person_id))[1])
              else coalesce(access.next_in_line(n.person_id),
                            (select bh from access.business_head() bh where bh is distinct from n.person_id)) end,
         n.is_empty
  from access.places(p_people, 'access') n;
$$;
comment on function access.approvers(uuid[]) is 'P5 cover: access.approver_of for many people in one statement.';
create or replace function access.approver_of(p_person uuid) returns uuid
  language sql stable security definer set search_path = public, pg_temp as $$
  select a.approver from access.approvers(array[p_person]) a;
$$;

-- Why the caller, who is HR, may not decide: in words, for the page and for a direct call.
create function access.held_back_text(p_person uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select 'You made the change that leaves ' || access.name_of(p_person) || ' without a Team Lead today (leave, access, a cover, a department or a manager), so you do not decide this. '
         || case when exists (select 1 from unnest(access.asked_of(p_person, 'access')) a join public.people h on h.id = a and h.role = 'hr')
                 then 'The Business Head or somebody else in HR does.' else access.deciders_text(p_person, 'access') || ' does.' end;
$$;
comment on function access.held_back_text(uuid) is 'P5 cover: the sentence for an HR person whose own act left this person without a Team Lead.';
create function private.why_not_decide(p_request_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select access.held_back_text(x.person_id) from public.access_requests x join access.hr_people() h on h.person_id = x.person_id and h.held_back
  where x.id = p_request_id and x.status = 'pending';
$$;
comment on function private.why_not_decide(uuid) is
  'P5 cover: why the caller in HR does not decide this waiting access request, when it is their own doing; null otherwise.';
revoke all on function private.why_not_decide(uuid) from public, anon;
grant execute on function private.why_not_decide(uuid) to authenticated, service_role;
do $do$
declare
  v text := replace(pg_get_functiondef('public.decide_access_request(uuid, boolean, text, timestamptz)'::regprocedure), chr(13), '');
  v_old text := 'message = ''You cannot decide this request''';
begin
  if (length(v) - length(replace(v, v_old, ''))) / length(v_old) <> 2 then
    raise exception 'P5 cover: decide_access_request does not refuse in two places';
  end if;
  execute replace(v, v_old, 'message = coalesce(private.why_not_decide(p_request_id), ''You cannot decide this request'')');
end $do$;

-- =====================================================================================================
-- D. No cover for HR's part
-- =====================================================================================================
create or replace function private.leads_access_of(p_person_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select (me.role = 'team_lead'
            and exists (select 1 from public.people p
                        where p.id = p_person_id and p.id <> me.id
                          and p.role <> all (access.managing_roles())
                          and p.department_id = any (private.department_ids(true))))
        or (p_person_id is not null and p_person_id <> me.id
            and me.role <> 'portal_admin'
            and exists (select 1 from access.approvers(array[p_person_id]) a join public.people h on h.id = a.approver
                        where h.role <> 'hr' and public.delegated_to_me(h.id, 'approvals')))
    from private.me() me), false);
$$;
comment on function private.leads_access_of(uuid) is
  'P5 cover: a Team Lead of this person''s department, or the stand-in of the one their access requests are with. Never the stand-in of somebody in HR.';

-- =====================================================================================================
-- E. Who is told that HR decided
-- =====================================================================================================
-- "HR decided in place of a Team Lead": not a direct manager in HR, who decides for their own people.
create function access.hr_stood_in(p_person uuid, p_decider uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.people h where h.id = p_decider and h.role = 'hr')
     and (access.lead_place(p_person, 'access')).is_empty
     and not exists (select 1 from public.people p where p.id = p_person and p.manager_id = p_decider);
$$;
comment on function access.hr_stood_in(uuid, uuid) is 'P5 cover: this decider is in HR and decides for the person because no Team Lead is there.';
-- A Team Lead who was asked and can no longer open the request (the person went to another team): in words that name neither
-- the person nor the client, and what they were asked is closed. Told directly, as threads.notify leaves such people out.
create function access.tell_former_leads(p_request uuid, p_decider uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n record;
begin
  for n in
    select x.id, x.recipient_id, x.created_at from public.notifications x
    join public.people t on t.id = x.recipient_id and t.role = 'team_lead' and t.auth_user_id is not null and auth_hooks.person_has_access(t.id)
    where x.record_type = 'access_request' and x.record_id = p_request and x.kind = 'access_requested' and x.on_behalf_of is null
  loop
    continue when threads.person_sees(n.recipient_id, 'access_request', p_request, null);
    update public.notifications set done_at = coalesce(done_at, now()), read_at = coalesce(read_at, now()) where id = n.id;
    insert into public.notifications (recipient_id, kind, reason, title, body, link_path, actor_id, priority)
    select n.recipient_id, k.kind, 'access', access.name_of(p_decider) || ' in HR decided an access request you were asked about',
           'You were asked on ' || alerts.at_text(n.created_at) || '. The person is not in your team any more, so you cannot open it.', '/access-requests', p_decider, k.priority
    from threads.notification_kinds() k where k.kind = 'access_decided';
  end loop;
end $$;
comment on function access.tell_former_leads(uuid, uuid) is
  'P5 cover: HR decided a request in place of a Team Lead who was asked and can no longer open it: tells them so without naming it, and closes what they were asked.';
do $do$
declare
  v text := replace(pg_get_functiondef('access.after_request_update()'::regprocedure), chr(13), '');
  v_old text := '    update public.notifications set done_at = now(), read_at = coalesce(read_at, now())
     where record_type = ''access_request'' and record_id = new.id and kind = ''access_requested'' and done_at is null;
';
begin
  if length(v) - length(replace(v, v_old, '')) <> length(v_old) then
    raise exception 'P5 cover: access.after_request_update does not close the other messages in one place';
  end if;
  execute replace(v, v_old, '    if new.status in (''approved'', ''declined'') and access.hr_stood_in(new.person_id, new.decider_id) then
      -- The Team Lead finds what they were asked, and reads who decided it.
      update public.notifications n set done_at = now(), read_at = coalesce(n.read_at, now())
       where n.record_type = ''access_request'' and n.record_id = new.id and n.kind = ''access_requested'' and n.done_at is null
         and not exists (select 1 from public.people t where t.id = n.recipient_id and t.role = ''team_lead'');
      perform threads.notify(
        ''access_decided'', ''access'',
        array(select n.recipient_id from public.notifications n join public.people t on t.id = n.recipient_id and t.role = ''team_lead''
              where n.record_type = ''access_request'' and n.record_id = new.id and n.kind = ''access_requested''
              union select d.lead_person_id from public.people p join public.departments d on d.id = p.department_id
                    join public.people t on t.id = d.lead_person_id and t.role = ''team_lead'' where p.id = new.person_id
              union select t.id from public.people p join public.people t on t.id = p.manager_id and t.role = ''team_lead'' where p.id = new.person_id
              union select b.id from public.people b where b.role = ''business_head'' and auth_hooks.person_has_access(b.id) and b.id <> new.person_id),
        new.decider_id,
        access.name_of(new.decider_id) || '' in HR '' || new.status || '' the request of '' || access.name_of(new.person_id) || '' for a '' || new.scope_type,
        ''Decided in place of the Team Lead.''
          || case when new.status = ''approved'' then '' Access until '' || to_char(new.grant_until at time zone work.time_zone(), ''DD Mon YYYY'') || ''.'' else '''' end
          || coalesce('' Note: '' || new.decision_note, ''''),
        ''/access-requests'', ''request='' || new.id, ''access_request'', new.id);
      perform access.tell_former_leads(new.id, new.decider_id);
    else
      update public.notifications set done_at = now(), read_at = coalesce(read_at, now())
       where record_type = ''access_request'' and record_id = new.id and kind = ''access_requested'' and done_at is null;
    end if;
');
end $do$;

-- access.ask_waiting: what is over in private.place_emptied goes. And a person without a login is not told and so not counted; the job asks them in the hour after they
-- first sign in, if the request still waits.
do $do$
declare
  v text := replace(pg_get_functiondef('access.ask_waiting()'::regprocedure), chr(13), '');
  l text[];
begin
  foreach l slice 1 in array array[
    ['begin
  for r in', 'begin
  delete from private.place_emptied e where upper(e.days) <= private.today();  -- all of its days are over
  for r in'],
    ['      perform threads.notify(''access_requested''', '      n := n + threads.notify(''access_requested'''],
    ['''leave_request'', r.id);
    end if;
    n := n + cardinality(v);', '''leave_request'', r.id);
      n := n + cardinality(v);
    end if;']] loop
    if length(v) - length(replace(v, l[1], '')) <> length(l[1]) then
      raise exception 'P5 cover: access.ask_waiting does not contain once: %', l[1];
    end if;
    v := replace(v, l[1], l[2]);
  end loop;
  execute v;
end $do$;

-- =====================================================================================================
-- F. Read once per statement
-- =====================================================================================================
-- private.oversees_access_of(x) as a set, without the Founder and the Business Head, who read every request.
create function private.reach_access_people() returns setof uuid
  language plpgsql stable security definer set search_path = public, pg_temp rows 50 as $$
declare
  me record;
  v_froms uuid[];
begin
  select m.id, m.role into me from private.me() m;
  if me.id is null then
    return;
  end if;
  return query select l from private.reach_line_people() l where l <> me.id;
  if me.role = 'team_lead' then
    return query select p.id from public.people p
      where p.department_id = any (private.department_ids(true)) and p.role <> all (access.managing_roles()) and p.id <> me.id;
  end if;
  if me.role <> 'portal_admin' then
    v_froms := array(select distinct d.from_person_id from public.delegations d join public.people f on f.id = d.from_person_id and f.role <> 'hr'
                     where d.to_person_id = me.id and public.delegated_to_me(d.from_person_id, 'approvals'));
    if cardinality(v_froms) > 0 then
      return query select a.person_id
        from access.approvers(array(
          -- Whose request could be with one of them: a lead or manager of theirs, up to two levels, and the last in the line.
          select p.id from public.people p
          left join public.departments d on d.id = p.department_id left join public.people m on m.id = p.manager_id
          where p.id <> me.id
            and (d.lead_person_id = any (v_froms) or p.manager_id = any (v_froms) or m.manager_id = any (v_froms)
                 or exists (select 1 from public.people t where t.id = any (v_froms) and t.role in ('founder', 'business_head'))))) a
        where a.approver = any (v_froms);
    end if;
  end if;
end $$;
comment on function private.reach_access_people() is
  'P5 cover: the people x for whom private.oversees_access_of(x) is true, once per statement, without the two who read every request. For the select policy of access_requests.';
create function private.reach_hr_access_people() returns setof uuid
  language sql stable security definer set search_path = public, pg_temp rows 50 as $$
  select h.person_id from access.hr_people() h where not h.held_back;
$$;
comment on function private.reach_hr_access_people() is
  'P5 cover: the people for whom private.hr_covers_access_of is true, once per statement. For the select policy of access_requests.';
revoke all on function private.reach_access_people(), private.reach_hr_access_people() from public, anon;
grant execute on function private.reach_access_people(), private.reach_hr_access_people() to authenticated, service_role;

-- private.reads_access_request, on the row's own columns.
alter policy access_requests_select on public.access_requests using (
  (select public.my_role()) in ('founder', 'business_head', 'portal_admin')
  or person_id = (select public.current_person_id())
  or person_id in (select private.reach_access_people())
  or (status = 'pending' and person_id in (select private.reach_hr_access_people()))
  or (decider_id = (select public.current_person_id()) and (select public.my_role()) = 'hr'));

-- One more column, why_not, so it is made again. What a row says is as in 20261227080000; the newest 200, those that wait
-- first, are picked before anything is worked out for them, and each person, client and project is asked about once. An HR person who is held
-- back reads that somebody's request waits and why they do not decide it: not for which client, nor the reason given.
drop function public.access_requests_overview();
create function public.access_requests_overview()
  returns table (id uuid, person_id uuid, person_name text, scope_type public.scope_type, scope_id uuid,
                 scope_label text, scope_path text, reason text, status public.access_status, shown_status text,
                 created_at timestamptz, decider_name text, decided_at timestamptz, decision_note text,
                 grant_until timestamptz, grant_id uuid, grant_ends_at timestamptz, approver_name text,
                 mine boolean, routed_to_me boolean, on_behalf_of_name text, can_decide boolean, can_revoke boolean, why_not text)
  language sql stable security definer set search_path = public, pg_temp as $$
  with me as materialized (select m.id, m.role, m.role in ('founder', 'business_head') as top from private.me() m),
  over as materialized (select o.id from me, private.reach_access_people() o(id) where not me.top),
  hr as materialized (select h.person_id, h.held_back from access.hr_people() h),
  reqs as materialized (
    select x.*, coalesce(h.held_back, false) and x.status = 'pending' and not exists (select 1 from over where over.id = x.person_id) as held,
           h.person_id is not null and not h.held_back as hr_decides
    from me join public.access_requests x
      on x.person_id = me.id or me.top or me.role = 'portal_admin' or x.person_id in (select over.id from over)
         or (x.status = 'pending' and x.person_id in (select hr.person_id from hr)) or (me.role = 'hr' and x.decider_id = me.id)
    left join hr h on h.person_id = x.person_id
    order by (x.status = 'pending') desc, x.created_at desc
    limit 200
  ),
  who as materialized (  -- each person once
    select a.person_id, a.approver, a.is_empty, public.delegated_to_me(a.approver, 'approvals') and ar.role <> 'hr' as covered,
           access.name_of(a.approver) as approver_name,
           case when w.waits then access.deciders_text(a.person_id, 'access') end as deciders,
           case when a.person_id = me.id then false when me.top then true
                when exists (select 1 from hr where hr.person_id = a.person_id and not hr.held_back) then true
                when exists (select 1 from over where over.id = a.person_id)
                then public.can_decide_access_request(a.person_id) and public.can_decide_request_of(a.person_id) else false end as decides,
           a.person_id <> me.id and (me.top or (exists (select 1 from over where over.id = a.person_id) and public.can_decide_request_of(a.person_id))) as oversees,
           me.role = 'hr' and not public.can_manage_person(a.person_id) as hr_only
    from me cross join access.approvers(array(select distinct reqs.person_id from reqs)) a
    left join public.people ar on ar.id = a.approver
    cross join lateral (select exists (select 1 from reqs r where r.person_id = a.person_id and r.status = 'pending') as waits) w
  ),
  scopes as materialized (  -- each client or project once
    select s.*, access.scope_label(s.scope_type, s.scope_id) as label, access.scope_path(s.scope_type, s.scope_id) as path,
           coalesce(case s.scope_type when 'brand' then public.can_see_brand(s.scope_id)
                                      when 'project' then public.can_see_project(s.scope_id) end, false) as sees
    from (select distinct reqs.scope_type, reqs.scope_id from reqs) s
  ),
  rows as (
    select r.*, not r.held and c.sees as sees, c.label, c.path,
           (r.status = 'pending' and r.hr_decides) or (me.role = 'hr' and r.decider_id = me.id and w.hr_only) as named,
           w.approver, w.is_empty, coalesce(w.covered, false) as covered, w.approver_name, w.deciders, w.decides, w.oversees
    from reqs r cross join me join who w on w.person_id = r.person_id
    join scopes c on c.scope_type = r.scope_type and c.scope_id = r.scope_id
  )
  select r.id, r.person_id, access.name_of(r.person_id), r.scope_type, case when not r.held then r.scope_id end,
         -- Round 2 (security L-4): the name only to a reader who can see the record or decides in place of a Team Lead; my
         -- own request by the reference I opened; anyone else "a brand".
         coalesce(case when r.sees or r.named then r.label
                       when r.person_id = me.id then access.label_for_me(r.scope_type, r.scope_id) end,
                  'a ' || r.scope_type::text),
         case when r.sees or r.person_id = me.id then r.path end,
         case when r.held then '' else r.reason end, r.status,
         case when r.status = 'approved' and g.id is not null and g.expires_at is not null and g.expires_at <= now()
              then 'expired' else r.status::text end,
         r.created_at, case when r.decider_id is not null then access.name_of(r.decider_id) end, r.decided_at,
         r.decision_note, r.grant_until, g.id, g.expires_at,
         case when r.status = 'pending' then r.deciders else r.approver_name end,
         r.person_id = me.id,
         coalesce(r.person_id <> me.id and (r.approver = me.id or r.covered
                                            or (r.status = 'pending' and r.is_empty and (r.hr_decides or me.role = 'business_head'))), false),
         case when r.person_id <> me.id and r.approver is distinct from me.id and r.covered
                   and not (r.is_empty and (r.hr_decides or me.role = 'business_head'))
              then r.approver_name end,
         r.status = 'pending' and r.decides,
         g.id is not null and (g.expires_at is null or g.expires_at > now())
           and (g.person_id = me.id or me.top or g.granted_by = me.id or r.oversees),
         case when r.held then access.held_back_text(r.person_id) end
  from rows r cross join me
  left join lateral (select ag.* from public.access_grants ag where ag.request_id = r.id
                     order by ag.created_at desc limit 1) g on true
  order by (r.status = 'pending') desc, r.created_at desc;
$$;
comment on function public.access_requests_overview() is
  'F17 approver queue and my requests: the newest 200 I may read, those that wait first, with labels, names, the grant, what I may do, and why_not when HR is held back by its own act (P5 cover).';
revoke all on function public.access_requests_overview() from public, anon;
grant execute on function public.access_requests_overview() to authenticated;

revoke all on all functions in schema access from public, anon, authenticated, service_role;

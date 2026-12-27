-- P5 cover, fix round (orchestration/reports/P5-round2-access-review.md: M-2, L-2, L-3). QUESTIONS.md Q-19, docs/04 §7.
--
--   A  private.place_acts keeps who made each change that decides whether a Team Lead is there, and what was there before.
--   B  access.places answers for many people in one statement who leads each of them today, or that nobody does; and the
--      same as if one person's own acts had not happened. 20261227080000 asked for one person at a time.
--   C  An HR person whose own act left somebody without a Team Lead does not decide that person's access requests while the
--      act holds. Another HR person or the Business Head does. The page says why.
--   D  Whoever covers for somebody in HR decides no access request.
--   E  When HR decides in place of a Team Lead, the Team Lead and every Business Head are told, and what the Team Lead was
--      asked stays open for them.
--   F  Access requests are read by sets that are worked out once per statement, not by a function per row.

-- =====================================================================================================
-- A. Whose act it was
-- =====================================================================================================
-- One row for a field that somebody changed: the last one who did, and what it held before that person's first change in a
-- row, so two steps count as one. Nobody signed in reads or writes it.
create table private.place_acts (
  table_name text not null,
  row_id uuid not null,
  field text not null,
  before text,
  by_person uuid references public.people (id),
  at timestamptz not null default now(),
  primary key (table_name, row_id, field)
);
create index on private.place_acts (by_person);
alter table private.place_acts enable row level security;
revoke all on private.place_acts from public, anon, authenticated, service_role;
comment on table private.place_acts is
  'P5 cover: who last changed what decides whether a person has a Team Lead today (role, department, manager, status, last day, lead of a department, dates of a cover or of leave), and what it was before. Written by triggers; read by access.places.';

create function private.note_place_act() returns trigger
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  o jsonb := to_jsonb(old);
  n jsonb := to_jsonb(new);
  f text;
begin
  foreach f in array tg_argv loop
    continue when o -> f is not distinct from n -> f;
    insert into private.place_acts as a (table_name, row_id, field, before, by_person)
    values (tg_table_name, new.id, f, o ->> f, public.current_person_id())
    on conflict (table_name, row_id, field) do update
      set before = case when a.by_person = excluded.by_person then a.before else excluded.before end,
          by_person = excluded.by_person, at = now();
  end loop;
  return null;
end $$;
comment on function private.note_place_act() is 'P5 cover: writes private.place_acts for the fields named with the trigger.';
revoke all on function private.note_place_act() from public, anon, authenticated, service_role;
create trigger people_76_place_acts after update of role, department_id, manager_id, employment_status, exit_on on public.people
  for each row execute function private.note_place_act('role', 'department_id', 'manager_id', 'employment_status', 'exit_on');
create trigger departments_76_place_acts after update of lead_person_id on public.departments
  for each row execute function private.note_place_act('lead_person_id');
create trigger delegations_76_place_acts after update of to_person_id, starts_on, ends_on on public.delegations
  for each row execute function private.note_place_act('to_person_id', 'starts_on', 'ends_on');
create trigger leave_requests_76_place_acts after update of from_date, to_date on public.leave_requests
  for each row execute function private.note_place_act('from_date', 'to_date');

create function access.before_act(p_table text, p_row uuid, p_field text, p_now text, p_without uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case when a.row_id is null then p_now else a.before end
  from (select 1) one left join private.place_acts a
    on a.table_name = p_table and a.row_id = p_row and a.field = p_field and a.by_person = p_without;
$$;
comment on function access.before_act(text, uuid, text, text, uuid) is
  'P5 cover: a field as it would be if this person had not changed it last.';

-- =====================================================================================================
-- B. Who leads each of them today
-- =====================================================================================================
-- p_without: as if this person's own acts had not happened: their changes above, leave of a Team Lead they approved
-- although the Team Lead had not asked for it (or for these days), and covers they wrote.
create function access.places(p_people uuid[], p_what text, p_without uuid default null)
  returns table (person_id uuid, lead uuid, is_empty boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  with x as materialized (
    select p.id,
           case when p_without is null then p.role else access.before_act('people', p.id, 'role', p.role::text, p_without)::public.app_role end as role,
           case when p_without is null then p.department_id else access.before_act('people', p.id, 'department_id', p.department_id::text, p_without)::uuid end as department_id,
           case when p_without is null then p.manager_id else access.before_act('people', p.id, 'manager_id', p.manager_id::text, p_without)::uuid end as manager_id
    from public.people p where p.id = any (p_people)
  ), dept as materialized (
    select d.id, case when p_without is null then d.lead_person_id
                      else access.before_act('departments', d.id, 'lead_person_id', d.lead_person_id::text, p_without)::uuid end as lead_id
    from public.departments d where d.id in (select x.department_id from x)
  ), dl as materialized (  -- the covers of today
    select d.from_person_id as from_id, d.to_id, d.covers, d.created_by
    from (select c.*,
                 case when p_without is null then c.to_person_id else access.before_act('delegations', c.id, 'to_person_id', c.to_person_id::text, p_without)::uuid end as to_id,
                 case when p_without is null then c.starts_on else access.before_act('delegations', c.id, 'starts_on', c.starts_on::text, p_without)::date end as from_day,
                 case when p_without is null then c.ends_on else access.before_act('delegations', c.id, 'ends_on', c.ends_on::text, p_without)::date end as to_day
          from public.delegations c
          where c.from_person_id in (select dept.lead_id from dept union all select x.manager_id from x union all select x.id from x)) d
    where private.today() between d.from_day and d.to_day and (p_without is null or d.created_by is distinct from p_without)
  ), st as materialized (  -- everybody who could be in the place, or stand in for it: are they here
    select p.id, p.role,
           case when p_without is null then auth_hooks.person_has_access(p.id)
                else access.before_act('people', p.id, 'employment_status', p.employment_status::text, p_without) <> 'exited'
                     and coalesce(access.before_act('people', p.id, 'exit_on', p.exit_on::text, p_without)::date >= private.today(), true) end as has_access,
           (case when p_without is null then p.employment_status::text
                 else access.before_act('people', p.id, 'employment_status', p.employment_status::text, p_without) end = 'on_leave'
            or exists (select 1 from public.leave_requests l
                       where l.person_id = p.id and l.status = 'approved' and private.today() between l.from_date and l.to_date
                         and (p_without is null or not coalesce(
                              (l.decided_by = p_without
                               and (l.created_by is distinct from l.person_id
                                    or exists (select 1 from private.place_acts a where a.table_name = 'leave_requests' and a.row_id = l.id
                                                 and a.by_person is distinct from l.person_id)))
                              or ((l.created_by = p_without
                                   or exists (select 1 from private.place_acts a where a.table_name = 'leave_requests' and a.row_id = l.id
                                                and a.by_person = p_without))
                                  and not exists (select 1 from public.people t where t.id = l.decided_by and t.role in ('founder', 'business_head'))), false)))) as on_leave
    from public.people p
    where p.id in (select dept.lead_id from dept union select x.manager_id from x union select dl.to_id from dl)
  ), cand as materialized (  -- a leave goes to the manager; an access request to the department's Team Lead, then a manager who is one
    select x.id as person_id, 1 as n, dept.lead_id from x join dept on dept.id = x.department_id where p_what = 'access'
    union all
    select x.id, 2, x.manager_id from x
  ), seen as (
    select c.person_id, c.n, c.lead_id,
           st.has_access and (not st.on_leave
             or (p_what = 'access' and exists (
                   select 1 from dl s join st t on t.id = s.to_id and t.has_access and t.role <> 'portal_admin'
                   where s.from_id = c.lead_id and s.to_id <> c.lead_id and s.to_id <> c.person_id
                     and 'approvals' = any (coalesce(s.covers, '{}'::text[]))
                     -- not somebody the person has chosen themself (public.can_decide_request_of)
                     and not (t.role not in ('founder', 'business_head')
                              and exists (select 1 from dl o where o.from_id = c.person_id and o.to_id = s.to_id))))) as there
    from cand c join st on st.id = c.lead_id and st.role = 'team_lead'
  )
  select x.id,
         case when r.has_lead then (select s.lead_id from seen s where s.person_id = x.id and s.there order by s.n limit 1) end,
         r.has_lead and x.role <> 'hr'
           and not exists (select 1 from seen s where s.person_id = x.id and s.there)
           and (exists (select 1 from seen s where s.person_id = x.id)
                or (x.role = 'employee'
                    and not exists (select 1 from dept join st on st.id = dept.lead_id where dept.id = x.department_id and st.has_access)))
  from x cross join lateral (select x.role <> all (access.managing_roles()) as has_lead) r;
$$;
comment on function access.places(uuid[], text, uuid) is
  'P5 cover (Q-19): for each of these people the Team Lead who decides their access requests or leave today (themself or through a stand-in), or is_empty when there should be one and nobody is there. With the third argument: as if that person''s own acts had not happened.';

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
-- C. Not whoever made the place empty
-- =====================================================================================================
create function access.emptied_by(p_people uuid[], p_by uuid) returns setof uuid
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v uuid[] := array(select n.person_id from access.places(p_people, 'access') n where n.is_empty);
begin
  if cardinality(v) > 0 then
    return query select w.person_id from access.places(v, 'access', p_by) w where not w.is_empty;
  end if;
end $$;
comment on function access.emptied_by(uuid[], uuid) is
  'P5 cover: those of these people who are without a Team Lead today only because of this person''s own acts, while they hold.';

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
    else
      update public.notifications set done_at = now(), read_at = coalesce(read_at, now())
       where record_type = ''access_request'' and record_id = new.id and kind = ''access_requested'' and done_at is null;
    end if;
');
end $do$;

-- access.ask_waiting: a person without a login is not told and so not counted; the job asks them in the hour after they
-- first sign in, if the request still waits.
do $do$
declare
  v text := replace(pg_get_functiondef('access.ask_waiting()'::regprocedure), chr(13), '');
  l text[];
begin
  foreach l slice 1 in array array[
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

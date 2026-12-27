-- P5 round 3: an act by HR that changes nothing on the day it is made (orchestration/reports/P5-round2-access-review.md, L-5).
-- QUESTIONS.md Q-19, docs/04 §7.
--
-- 20261227081000 keeps an HR person's act when it takes away what was there. Where the Team Lead was away already, or the
-- person came to the team later, nothing was taken away and nothing was kept, also when that act was soon all that kept the
-- Team Lead away. Now each change also asks, for the Team Leads of the people it concerns: is somebody in HR the only reason
-- that this Team Lead is not here? That HR person is then held back for these people, as for everybody else in the team.
--
--   A reason is   the status "on leave" (whoever set it, from the audit log), or approved leave (access.leave_ideas).
--   Not a reason  a last day or access that ended. Who was in the team then is kept already (has_team). For somebody who comes
--                 later, a department whose Team Lead has left is the ordinary case of the user's answer: HR decides.
--   One reason of somebody else, such as leave the Team Lead asked for, is enough: then nobody in HR is held back for that day.
-- It is worked out anew at each change (what = 'kept_away'), so it ends as soon as there is another reason, too.

-- Who in HR is behind everything that keeps this Team Lead away on that day.
create function access.kept_away(p_leads uuid[], p_days date[]) returns table (lead_id uuid, day date, by_person uuid)
  language sql stable security definer set search_path = public, pg_temp as $$
  with f as materialized (
    select p.id, p.employment_status = 'on_leave' as long_leave, coalesce(p.exit_on, 'infinity'::date) as last_day
    from public.people p where p.id = any (p_leads) and p.role = 'team_lead' and p.employment_status <> 'exited'
  ), setter as materialized (  -- the last time the status became "on leave"
    select f.id, g.actor_id
    from f cross join lateral (
      select a.actor_id from public.audit_log a
      where a.table_name = 'people' and a.record_id = f.id and a.action = 'update'
        and a.after ->> 'employment_status' = 'on_leave' and a.before ->> 'employment_status' is distinct from 'on_leave'
      order by a.id desc limit 1) g
    where f.long_leave and exists (select 1 from public.people h where h.id = g.actor_id and h.role = 'hr' and h.id <> f.id)
  ), off as materialized (
    select l.person_id, l.from_date, l.to_date, i.asked_from, i.asked_to, i.by_people
    from public.leave_requests l left join lateral access.leave_ideas(array[l.id]) i on true
    where l.status = 'approved' and l.person_id in (select f.id from f) and l.to_date >= (select min(d) from unnest(p_days) d)
  ), reasons as materialized (
    select f.id as lead_id, d.day, array(select s.actor_id from setter s where s.id = f.id) as by_people
    from f cross join unnest(p_days) d(day) where f.long_leave and f.last_day >= d.day
    union all
    select f.id, d.day, case when o.by_people is null or coalesce(d.day between o.asked_from and o.asked_to, false) then '{}' else o.by_people end
    from off o join f on f.id = o.person_id join unnest(p_days) d(day) on d.day between o.from_date and o.to_date and f.last_day >= d.day
  )
  select r.lead_id, r.day, h from reasons r cross join unnest(r.by_people) h
  group by 1, 2, 3
  having count(*) = (select count(*) from reasons x where x.lead_id = r.lead_id and x.day = r.day);
$$;
comment on function access.kept_away(uuid[], date[]) is
  'P5 round 3 (Q-19): for each of these Team Leads and days, whoever in HR is behind everything that keeps them away: the status "on leave" they set, or leave that is their idea (access.leave_ideas). Nobody when one reason is somebody else''s. A last day is no such reason.';
revoke all on function access.kept_away(uuid[], date[]) from public, anon, authenticated, service_role;

alter table private.place_emptied drop constraint place_emptied_what_check;
alter table private.place_emptied add constraint place_emptied_what_check check (what in ('is_here', 'covered', 'has_team', 'place', 'kept_away'));

do $do$
declare
  v text := replace(pg_get_functiondef('private.note_empty_places()'::regprocedure), chr(13), '');
  l text[];
begin
  foreach l slice 1 in array array[
    -- Somebody new takes nothing away.
    ['where me.role = ''hr'' and tg_table_name <> ''leave_requests'';',
     'where me.role = ''hr'' and tg_table_name <> ''leave_requests'' and not (tg_table_name = ''people'' and tg_op = ''INSERT'');'],
    ['  -- Nobody in HR had a part in it, and nothing is kept for these people that could be over now.',
     '  -- Nobody in HR had a part in it, nothing is kept for these people that could be over now, and no Team Lead of theirs is away.'],
    ['     and not (tg_table_name = ''leave_requests'' and exists (select 1 from access.leave_ideas(v_ids))) then',
     '     and not (tg_table_name = ''leave_requests'' and exists (select 1 from access.leave_ideas(v_ids)))
     and not exists (
       select 1 from public.people t
       where t.id in (select p.manager_id from public.people p where p.id = any (v_people)
                      union select d.lead_person_id from public.departments d join public.people p on p.department_id = d.id where p.id = any (v_people))
         and t.role = ''team_lead''
         and (t.employment_status = ''on_leave''
              or exists (select 1 from public.leave_requests q where q.person_id = t.id and q.status = ''approved'' and q.to_date >= private.today()))) then'],
    -- The days a Team Lead asked for begin and end within a leave: of every leave ahead now, not only of the changed ones.
    ['  ), f as (
    select q.from_date, q.to_date from public.leave_requests q where q.status = ''approved'' and q.person_id in (select l.id from l)',
     '  ), ideas as (
    select i.asked_from, i.asked_to
    from access.leave_ideas(array(select q.id from public.leave_requests q where q.status = ''approved'' and q.to_date >= private.today() and q.person_id in (select l.id from l))) i
  ), f as (
    select q.from_date, q.to_date from public.leave_requests q where q.status = ''approved'' and q.person_id in (select l.id from l)'],
    ['    union all select i.asked_from from access.leave_ideas(case when tg_table_name = ''leave_requests'' then v_ids end) i
    union all select i.asked_to + 1 from access.leave_ideas(case when tg_table_name = ''leave_requests'' then v_ids end) i',
     '    union all select i.asked_from from ideas i union all select i.asked_to + 1 from ideas i'],
    ['  ), back as (', '  ), kept as materialized (  -- a Team Lead of theirs is away only because of somebody in HR, whenever that was done
    select k.* from access.kept_away(array(select distinct x from was cross join unnest(was.leads) x), v_days) k
  ), anew as (
    delete from private.place_emptied e where e.person_id = any (v_people) and e.what = ''kept_away''
  ), back as ('],
    ['    where w.was_there and not w.is_there and w.person_id <> i.by_person
    group by 1, 2, 3) t;',
     '    where w.was_there and not w.is_there and w.person_id <> i.by_person
    group by 1, 2, 3
    union all
    select w.person_id, k.by_person, ''kept_away'', range_agg(w.span)
    from was w join kept k on k.lead_id = any (w.leads) and k.day = w.day
    where w.what = ''is_here'' and not w.is_there and w.person_id <> k.by_person
    group by 1, 2) t;']] loop
    if length(v) - length(replace(v, l[1], '')) <> length(l[1]) then
      raise exception 'P5 round 3: private.note_empty_places does not contain once: %', l[1];
    end if;
    v := replace(v, l[1], l[2]);
  end loop;
  execute v;
end $do$;
create trigger people_77_places after insert on public.people referencing new table as new_rows
  for each statement execute function private.note_empty_places();

comment on table private.place_emptied is
  'P5 cover (Q-19): this HR person''s own change took away what made this person led (a Team Lead who is here, a stand-in, any Team Lead, or the place as a whole), or is all that keeps a Team Lead of theirs away (access.kept_away), and the days on which it is missing since. A day goes again when it is back, whoever brings it back. Written by the triggers of private.note_empty_places; nobody signed in reads it.';

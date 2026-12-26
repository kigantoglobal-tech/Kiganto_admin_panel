-- P4-T03, review L-11 (20261226141000): a due date that is moved counts in one week, whichever way it is moved and whenever.
-- Three weeks of March 2025: 3 to 9, 10 to 16, 17 to 23; times IST. Fixtures are fictional and rolled back. The changes
-- are audit rows of the past, written with the triggers off.
begin;
select plan(15);

create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('p4t03m:' || p)::uuid $$;
create function pg_temp.at(p text) returns timestamptz language sql immutable as $$ select ('2025-' || p || '+05:30')::timestamptz $$;
set local session_replication_role = replica;
update public.departments set created_at = pg_temp.at('01-01 09:00');
delete from public.audit_log;   -- the seed's own changes, made long after March 2025
insert into public.projects (id, code, name, kind, unit_id, department_id, owner_id, status, created_at)
select pg_temp.i('P'), 'KPIM-1', 'Kpi project', 'campaign', d.unit_id, d.id, 'a0000000-0000-4000-8000-000000000009', 'active', pg_temp.at('02-20 10:00') from public.departments d where d.code = 'social_media';

-- An open task of 2 points and an open milestone whose due day went p_days[1], p_days[2], ... at p_at[1], p_at[2], ...
-- Answers the denominators of TL-02 and TL-01 in the three weeks, 'tasks | milestones'; undone afterwards.
create function pg_temp.weeks(p_days text[], p_at text[]) returns text language plpgsql as $$
declare
  v text;
begin
  begin
    execute 'set local session_replication_role = replica';
    insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, effort, status, due_at, created_at)
    select pg_temp.i('T'), 'KPIM-T', 'Kpi task', d.id, 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', 's', 'assigned',
           pg_temp.at(p_days[cardinality(p_days)] || ' 18:30'), pg_temp.at('02-20 10:00') from public.departments d where d.code = 'social_media';
    insert into public.milestones (id, project_id, name, due_on, status, created_at) values (pg_temp.i('M'), pg_temp.i('P'), 'Kpi', ('2025-' || p_days[cardinality(p_days)])::date, 'planned', pg_temp.at('02-20 10:00'));
    for n in 1 .. coalesce(cardinality(p_at), 0) loop
      insert into public.audit_log (action, table_name, record_id, at, before, after)
      select 'update', 'tasks', t.id, pg_temp.at(p_at[n]), to_jsonb(t) || jsonb_build_object('due_at', pg_temp.at(p_days[n] || ' 18:30')), to_jsonb(t) || jsonb_build_object('due_at', pg_temp.at(p_days[n + 1] || ' 18:30')) from public.tasks t where t.id = pg_temp.i('T');
      insert into public.audit_log (action, table_name, record_id, at, before, after)
      select 'update', 'milestones', m.id, pg_temp.at(p_at[n]), to_jsonb(m) || jsonb_build_object('due_on', '2025-' || p_days[n]), to_jsonb(m) || jsonb_build_object('due_on', '2025-' || p_days[n + 1]) from public.milestones m where m.id = pg_temp.i('M');
    end loop;
    select string_agg(trim_scale(t.denominator)::text, ' ' order by w.f) || ' | ' || string_agg(trim_scale(m.denominator)::text, ' ' order by w.f) into v
    from (values (date '2025-03-03'), ('2025-03-10'), ('2025-03-17')) w(f)
    cross join lateral kpi.tl_02(w.f, w.f + 6) t cross join lateral kpi.tl_01(w.f, w.f + 6) m
    where t.subject_type = 'department' and m.subject_type = 'department' and t.subject_id = m.subject_id
      and t.subject_id = (select d.id from public.departments d where d.code = 'social_media');
    raise exception using errcode = 'XT001', message = v;
  exception when sqlstate 'XT001' then v := sqlerrm;
  end;
  return v;
end $$;

select is(pg_temp.weeks('{03-18}', '{}'), '0 0 2 | 0 0 1', 'due on Tuesday the 18th, never moved: the third week');
-- Back
select is(pg_temp.weeks('{03-18,03-12}', '{03-14 10:00}'), '0 0 2 | 0 0 1', 'moved back on the 14th to the 12th, which had passed: it stays in its own week');
select is(pg_temp.weeks('{03-18,03-05}', '{03-14 10:00}'), '0 0 2 | 0 0 1', 'moved back into a week that is over: the same, and not lost');
select is(pg_temp.weeks('{03-18,03-12}', '{03-10 10:00}'), '0 2 0 | 0 1 0', 'moved back on the 10th to the 12th, still to come: the week of the 12th');
select is(pg_temp.weeks('{03-18,03-12}', '{03-20 10:00}'), '0 0 2 | 0 0 1', 'moved back after both had passed: the week of the 18th');
-- On
select is(pg_temp.weeks('{03-12,03-18}', '{03-10 10:00}'), '0 0 2 | 0 0 1', 'moved on in time: the week of the 18th');
select is(pg_temp.weeks('{03-12,03-18}', '{03-14 10:00}'), '0 2 0 | 0 1 0', 'moved on after the 12th had passed: the miss stays in the week of the 12th');
select is(pg_temp.weeks('{03-12,03-18}', '{03-20 10:00}'), '0 2 0 | 0 1 0', 'moved on after both had passed: the week of the 12th');
-- The two neighbouring weeks together: always one task and one milestone.
select is(array(select x.r from (select n, (split_part(w, ' ', 2)::int + split_part(w, ' ', 3)::int) || ' ' || (split_part(split_part(w, ' | ', 2), ' ', 2)::int + split_part(split_part(w, ' | ', 2), ' ', 3)::int) as r
          from (values (1, pg_temp.weeks('{03-18,03-12}', '{03-10 10:00}')), (2, pg_temp.weeks('{03-18,03-12}', '{03-14 10:00}')), (3, pg_temp.weeks('{03-18,03-12}', '{03-20 10:00}')),
                       (4, pg_temp.weeks('{03-12,03-18}', '{03-10 10:00}')), (5, pg_temp.weeks('{03-12,03-18}', '{03-14 10:00}')), (6, pg_temp.weeks('{03-12,03-18}', '{03-20 10:00}'))) v(n, w)) x order by x.n),
  array_fill('2 1'::text, array[6]), 'the weeks of the 10th and the 17th added up, moved back and moved on, early, between and late: one task, one milestone');
select is(pg_temp.weeks('{03-18,03-05}', '{02-25 10:00}'), '2 0 0 | 1 0 0', 'moved back in February to a day still to come: that week');
select is(pg_temp.weeks('{03-18,03-05,03-06}', '{03-14 10:00,03-15 10:00}'), '0 0 2 | 0 0 1', 'moved back twice, both times to a day that had passed: its own week');
select is(pg_temp.weeks('{03-18,03-12,03-18}', '{03-14 10:00,03-14 10:05}'), '0 0 2 | 0 0 1', 'a slip, put right five minutes later: its own week');

-- As a person does it: with the triggers on, today.
set local session_replication_role = replica;
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, effort, status, due_at, created_at)
select pg_temp.i('L'), 'KPIM-L', 'Kpi task', d.id, 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', 's', 'assigned', now() + interval '4 days', now() - interval '40 days' from public.departments d where d.code = 'social_media';
set local session_replication_role = origin;
update public.tasks set due_at = now() - interval '17 days' where id = pg_temp.i('L');
select is((select count(*)::int from kpi.due_records('tasks', 'due_at', work.local_date(now()) + 1, work.local_date(now()) + 10, 't.key = ''KPIM-L''')), 1, 'an open task moved today from next week to 17 days ago: still due next week');
select is((select count(*)::int from kpi.due_records('tasks', 'due_at', work.local_date(now()) - 30, work.local_date(now()), 't.key = ''KPIM-L''')), 0, 'and not in the weeks that are over');
select is((select count(*)::int from pg_proc p cross join unnest(array['anon', 'authenticated', 'service_role']) r
           where p.pronamespace = 'kpi'::regnamespace and p.proname in ('due_that_counts', 'due_records') and has_function_privilege(r, p.oid, 'EXECUTE')), 0, 'the two functions are still the owner''s only');

select * from finish();
rollback;

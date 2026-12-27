-- P5 (audit M-3 = S-4, S-20): the lines of a daily update, migration 20261227110000_07g_daily_update_lines.sql.
--   save     the update and its lines in one step: added, changed, taken off (kept), all or nothing;
--   limits   hours of a line and of a day, a line twice, a line of nothing, a day after today;
--   who      a task or a client the person may not use; somebody else's update; the Portal Admin; nobody signed in;
--   stale    a form filled before the last change, of the text or of a line, is refused;
--   reads    the author, their line and the top read the lines, HR and the Account Manager do not; the Account Manager gets
--            the lines of their client through brand_work_lines, without the ones taken off;
--   form     my_daily_update offers moved and open tasks and the clients of the person, to the person only.
-- Fixtures are fictional (G-13), in this rolled-back transaction. now() stands still in it, so "somebody saved since" is
-- made by moving a stored time back.
begin;
select plan(48);

update public.people set auth_user_id = id, first_sign_in_at = now() - interval '39 days', created_at = now() - interval '40 days'
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.b(n int) returns uuid language sql as $$ select ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.t(n int) returns uuid language sql as $$ select ('d0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.today() returns date language sql as $$ select work.local_date(now()) $$;

-- One text value of a statement run as person p. What it wrote stays, unless it failed: then "sqlstate detail message".
create function pg_temp.as_person(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
  v_detail text;
begin
  perform set_config('request.jwt.claims', case when p is null then '' else json_build_object('sub', p, 'role', 'authenticated')::text end, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail;
    res := concat_ws(' ', sqlstate, nullif(v_detail, ''), sqlerrm);
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- Saves today's (or another day's) update as p, with the version the database has now, unless one is given.
create function pg_temp.save(p uuid, p_text text, p_lines jsonb, p_submit boolean default true, p_day date default pg_temp.today(),
                             p_seen text default 'now') returns text language plpgsql as $$
declare
  v_seen timestamptz := case when p_seen = 'now'
    then (select private.daily_update_version(u.id) from public.daily_updates u where u.person_id = p and u.work_date = p_day)
    else p_seen::timestamptz end;
begin
  return pg_temp.as_person(p, format('select public.save_daily_update(%L, %L, %L, %L, %L) ->> ''submitted''', p_day,
    jsonb_build_object('completed', p_text, 'no_blocker', true, 'next_step', 'Next'), p_submit, p_lines, v_seen));
end $$;
create function pg_temp.task(n int, h numeric default null) returns jsonb language sql as $$ select jsonb_build_object('task_id', pg_temp.t(n), 'hours', h) $$;
create function pg_temp.brand(n int, h numeric default null) returns jsonb language sql as $$ select jsonb_build_object('brand_id', pg_temp.b(n), 'hours', h) $$;
create function pg_temp.all_of(variadic p jsonb[]) returns jsonb language sql as $$ select to_jsonb(p) $$;
-- What is stored: the text, and the lines that count.
create function pg_temp.stored(p uuid, p_day date default pg_temp.today()) returns text language sql as $$
  select u.completed || ': ' || coalesce((
      select string_agg(coalesce(t.key, '-') || ' ' || coalesce(b.slug, '-') || ' ' || coalesce(i.hours::text, 'none'), ', '
                        order by t.key nulls last, b.slug)
      from public.daily_update_items i left join public.tasks t on t.id = i.task_id left join public.brands b on b.id = i.brand_id
      where i.daily_update_id = u.id and i.removed_at is null), 'no lines')
  from public.daily_updates u where u.person_id = p and u.work_date = p_day;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- =====================================================================================================
-- shape
-- =====================================================================================================
select is((select string_agg(p.proname || ' ' || p.prosecdef || ' ' || has_function_privilege('anon', p.oid, 'execute') || ' '
                             || has_function_privilege('authenticated', p.oid, 'execute'), ', ' order by p.proname)
           from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('my_daily_update', 'save_daily_update')),
  'my_daily_update false false true, save_daily_update false false true',
  'both run as the caller, for signed-in people only');

-- =====================================================================================================
-- save
-- =====================================================================================================
select is(pg_temp.save(pg_temp.p(10), 'Draft', pg_temp.all_of(pg_temp.task(1, 2.5), pg_temp.brand(2)), false), 'false',
  'a draft with two lines is kept and is not submitted');
select is(pg_temp.stored(pg_temp.p(10)), 'Draft: KG-1001 demo-foods 2.50, - test-threads none',
  'a line on a task carries the task''s client; hours that were not given stay missing (G-10)');
select is(pg_temp.save(pg_temp.p(10), 'Done', pg_temp.all_of(pg_temp.task(1, 3), pg_temp.task(4, 1.25))), 'true', 'submitted, with other lines');
select is(pg_temp.stored(pg_temp.p(10)), 'Done: KG-1001 demo-foods 3.00, KG-1004 test-threads 1.25',
  'the hours of one line changed, one was added, one was taken off');
select is((select string_agg(b.slug || ' ' || (i.removed_at is not null), ',') from public.daily_update_items i
           join public.daily_updates u on u.id = i.daily_update_id join public.brands b on b.id = i.brand_id
           where u.person_id = pg_temp.p(10) and u.work_date = pg_temp.today() and i.task_id is null),
  'test-threads true', 'the line that was taken off is kept (G-02)');
select is(pg_temp.save(pg_temp.p(10), 'Done', pg_temp.all_of(pg_temp.task(1, 3), pg_temp.task(4, 1.25), pg_temp.brand(2, 1))), 'true',
  'the same client can come back as a new line');
select is(pg_temp.stored(pg_temp.p(10)), 'Done: KG-1001 demo-foods 3.00, KG-1004 test-threads 1.25, - test-threads 1.00',
  'a submitted update is corrected with its lines');
select is(pg_temp.save(pg_temp.p(13), 'Numbers', '[]'), 'true', 'no line is required');
select is(pg_temp.save(pg_temp.p(1), 'Founder', '[]'), 'true', 'the Founder may write one too');

-- =====================================================================================================
-- limits: each is refused, and nothing of the save stays
-- =====================================================================================================
select matches(pg_temp.save(pg_temp.p(10), 'X', pg_temp.all_of(pg_temp.task(1, 0))), '^22023 .*in one line', 'no hours is not 0 hours');
select matches(pg_temp.save(pg_temp.p(10), 'X', pg_temp.all_of(pg_temp.task(1, -1))), '^22023 .*in one line', 'hours below 0');
select matches(pg_temp.save(pg_temp.p(10), 'X', pg_temp.all_of(pg_temp.task(1, 24.25))), '^22023 .*in one line', 'more than 24 hours in a line');
select matches(pg_temp.save(pg_temp.p(10), 'X', pg_temp.all_of(pg_temp.task(1, 1.255))), '^22023 .*in one line', 'hours are not rounded in silence');
select matches(pg_temp.save(pg_temp.p(10), 'X', pg_temp.all_of(pg_temp.task(1, 20), pg_temp.brand(2, 4.25))), '^22023 .*one day', 'more than 24 hours in a day');
select is(pg_temp.save(pg_temp.p(10), 'Done', pg_temp.all_of(pg_temp.task(1, 1), pg_temp.brand(1, 23))), 'true',
  '24 hours are allowed, also when the lines before were others');
select is(pg_temp.save(pg_temp.p(10), 'Done', pg_temp.all_of(pg_temp.task(1, 23), pg_temp.brand(1, 1))), 'true',
  'hours moved from one line to another do not count twice on the way');
select matches(pg_temp.save(pg_temp.p(10), 'X', pg_temp.all_of(pg_temp.task(1, 1), pg_temp.task(1, 2))), '^22023 .*once', 'the same task twice');
select matches(pg_temp.save(pg_temp.p(10), 'X', '[{"hours": 2}]'), '^22023 .*names a task or a client', 'hours for nothing');
select is(pg_temp.stored(pg_temp.p(10)), 'Done: KG-1001 demo-foods 23.00, - demo-foods 1.00', 'after all these, text and lines are as they were');
select matches(pg_temp.save(pg_temp.p(10), 'X', pg_temp.all_of(pg_temp.task(1, 1)), true, pg_temp.today() + 1), '^42501 .*today or an earlier day',
  'a day after today is not submitted, with lines or without');
select is((select count(*)::int from public.daily_updates where person_id = pg_temp.p(10) and work_date > pg_temp.today()), 0, 'and nothing of it stays');

-- =====================================================================================================
-- who
-- =====================================================================================================
select matches(pg_temp.save(pg_temp.p(10), 'X', pg_temp.all_of(pg_temp.task(1, 1), pg_temp.task(31, 1))),
  '^42501 ' || pg_temp.t(31) || ' ', 'a task the person cannot read is refused, and named');
select matches(pg_temp.save(pg_temp.p(10), 'X', pg_temp.all_of(pg_temp.brand(4, 1))), '^42501 ' || pg_temp.b(4) || ' ',
  'a client the person does not work on is refused');
select is(pg_temp.stored(pg_temp.p(10)), 'Done: KG-1001 demo-foods 23.00, - demo-foods 1.00', 'and nothing of it stays');
select matches(pg_temp.save(pg_temp.p(14), 'X', '[]'), '^42501', 'the Portal Admin writes none');
select matches(pg_temp.as_person(null, format('select public.save_daily_update(%L, ''{}'', false, ''[]'')', pg_temp.today())), '^42501', 'nobody signed in');
-- By a direct call to the table, the same rules.
select matches(pg_temp.as_person(pg_temp.p(9), format('insert into public.daily_update_items (daily_update_id, brand_id, hours) select id, %L, 1 from public.daily_updates where person_id = %L returning id::text',
  pg_temp.b(1), pg_temp.p(10))), '^42501', 'the Team Lead adds no line to somebody else''s update');
select is(pg_temp.as_person(pg_temp.p(9), 'with x as (update public.daily_update_items set hours = 2 returning 1) select count(*)::text from x'), '0',
  'and changes none');
select matches(pg_temp.as_person(pg_temp.p(10), format('update public.daily_update_items set brand_id = %L where task_id = %L and removed_at is null returning id::text',
  pg_temp.b(2), pg_temp.t(1))), '^42501 .*only the hours', 'the author does not move a line to another client');
select matches(pg_temp.as_person(pg_temp.p(10), 'update public.daily_update_items set removed_at = null where removed_at is not null returning id::text'),
  '^42501 .*only the hours', 'a line that was taken off stays off');
select matches(pg_temp.as_person(pg_temp.p(10), format('insert into public.daily_update_items (daily_update_id, task_id, brand_id, hours) select id, %L, %L, 1 from public.daily_updates where person_id = %L returning id::text',
  pg_temp.t(4), pg_temp.b(1), pg_temp.p(10))), '^42501 .*client of that task', 'the hours of a task do not go to another client');
select matches(pg_temp.as_person(pg_temp.p(10), format('update public.daily_update_items set hours = 2 where brand_id = %L and task_id is null and removed_at is null returning id::text',
  pg_temp.b(1))), '^22023 .*one day', 'the limit of a day holds for one line too');
-- After leaving a client: the hours may be corrected and the line taken off; a new line is refused.
update public.brand_members set to_date = pg_temp.today() - 1 where brand_id = pg_temp.b(1) and person_id = pg_temp.p(10);
select is(pg_temp.save(pg_temp.p(10), 'Done', pg_temp.all_of(pg_temp.brand(1, 2))), 'true', 'left the client: the hours of an own line are corrected');
select is(pg_temp.save(pg_temp.p(10), 'Done', pg_temp.all_of(pg_temp.brand(2, 2))), 'true', 'and it is taken off');
select matches(pg_temp.save(pg_temp.p(10), 'X', pg_temp.all_of(pg_temp.brand(1, 2))), '^42501', 'but not added again');
update public.brand_members set to_date = null where brand_id = pg_temp.b(1) and person_id = pg_temp.p(10);

-- =====================================================================================================
-- stale
-- =====================================================================================================
select matches(pg_temp.save(pg_temp.p(10), 'X', '[]', true, pg_temp.today(), null), '^P0001 stale', 'a form opened before there was an update');
update public.daily_updates set updated_at = now() - interval '2 hours' where person_id = pg_temp.p(10);
update public.daily_update_items i set updated_at = now() - interval '1 hour' from public.daily_updates u where u.id = i.daily_update_id and u.person_id = pg_temp.p(10);
select matches(pg_temp.save(pg_temp.p(10), 'X', '[]', true, pg_temp.today(), (now() - interval '2 hours')::text), '^P0001 stale',
  'a form filled before a line changed, the text being the same');
select is(pg_temp.stored(pg_temp.p(10)), 'Done: - test-threads 2.00', 'and nothing of it stays');
select is(pg_temp.save(pg_temp.p(10), 'Done', pg_temp.all_of(pg_temp.brand(2, 2), pg_temp.task(1, 4)), true, pg_temp.today(), (now() - interval '1 hour')::text), 'true',
  'the newest version is accepted');

-- =====================================================================================================
-- reads
-- =====================================================================================================
select is((select string_agg(n || ':' || pg_temp.as_person(pg_temp.p(n), format(
             'select count(*)::text from public.daily_update_items i where i.removed_at is null and i.daily_update_id = %L',
             (select id from public.daily_updates where person_id = pg_temp.p(10) and work_date = pg_temp.today()))), ' ' order by n)
           from generate_series(1, 14) n),
  '1:2 2:2 3:2 4:0 5:0 6:0 7:0 8:0 9:2 10:2 11:0 12:0 13:0 14:0',
  'the lines: the author, their line, the Founder and the Business Head; not HR, not the Account Manager');
select is(pg_temp.as_person(pg_temp.p(8), format('select string_agg(coalesce(task_key, ''-'') || '' '' || hours, '','') from public.brand_work_lines(%L, %L, %L) where line_id is not null',
  pg_temp.b(1), pg_temp.today(), pg_temp.today())), 'KG-1001 4.00', 'the Account Manager on the client''s Work tab: its line, without the ones taken off');
select is(pg_temp.as_person(pg_temp.p(8), format('select string_agg(coalesce(task_key, ''-'') || '' '' || hours, '','') from public.brand_work_lines(%L, %L, %L) where line_id is not null',
  pg_temp.b(2), pg_temp.today(), pg_temp.today())), '- 2.00', 'and the other client has its own');

-- =====================================================================================================
-- form
-- =====================================================================================================
insert into public.task_events (task_id, actor_id, kind, from_value, to_value, at) values
  (pg_temp.t(6), pg_temp.p(10), 'status', 'assigned', 'in_progress', now()),
  (pg_temp.t(7), pg_temp.p(10), 'status', 'assigned', 'in_progress', now() - interval '3 days');
update public.tasks set closed_at = now() - interval '3 days', approved_at = now() - interval '3 days' where id = pg_temp.t(6);
create function pg_temp.offered(p uuid) returns text language sql as $$
  select pg_temp.as_person(p, format($q$
    select concat_ws(' | ', (select string_agg((x ->> 'key') || case when (x ->> 'moved')::boolean then '*' else '' end, ' ' order by x ->> 'key') from jsonb_array_elements(d -> 'tasks') x),
                            (select string_agg(x ->> 'name', ', ') from jsonb_array_elements(d -> 'brands') x))
    from public.my_daily_update(%L) d $q$, pg_temp.today())) $$;
select is(pg_temp.offered(pg_temp.p(10)),
  'KG-1001 KG-1002 KG-1003 KG-1004 KG-1005 KG-1006* KG-1007 KG-1008 | '
    || (select string_agg(name, ', ' order by name) from public.brands where id in (pg_temp.b(1), pg_temp.b(2), pg_temp.b(6))),
  'offered: the task moved that day (closed long ago), the open ones, and the person''s clients');
select is(pg_temp.offered(pg_temp.p(13)), 'KG-1035 KG-1036', 'Finance is offered its tasks and no client');
select is(pg_temp.as_person(pg_temp.p(10), format($q$
    select (d -> 'update' ->> 'completed') || ' ' || (d ->> 'version' is not null) || ' ' || string_agg(coalesce(x ->> 'task_key', x ->> 'brand_name') || ' ' || (x ->> 'hours'), ',' order by x ->> 'task_key')
    from public.my_daily_update(%L) d, jsonb_array_elements(d -> 'lines') x group by d $q$, pg_temp.today())),
  'Done true KG-1001 4.00,' || (select name from public.brands where id = pg_temp.b(2)) || ' 2.00', 'the stored update comes with its version and its lines');
select is(pg_temp.as_person(pg_temp.p(9), format('select coalesce(d ->> ''update'', ''none'') || '' '' || (d ->> ''lines'') from public.my_daily_update(%L) d', pg_temp.today())),
  'none []', 'and only to its author');
select is(pg_temp.as_person(null, format('select (d - ''version'')::text from public.my_daily_update(%L) d', pg_temp.today())),
  '{"lines": [], "tasks": [], "brands": [], "update": null}', 'nobody signed in gets nothing');

select * from finish();
rollback;

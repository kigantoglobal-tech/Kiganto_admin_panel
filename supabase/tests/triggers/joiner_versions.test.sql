-- P5 B10 (20261228090000_52_joiner_versions): Create and the approval of a joiner sheet name the version that was read.
-- All fixtures are fictional (G-13) and live in this rolled-back transaction. now() stands still in it, so the owner
-- sets updated_at by hand where a version has to be an older one.
begin;
select plan(29);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- As person p (01 founder, 02 business head, 09 team lead, 11 HR): the value, or the SQLSTATE.
create function pg_temp.as_(p int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-0000000000' || lpad(p::text, 2, '0'), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then
    res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.s(n int) returns uuid language sql immutable as $$ select ('e5b10000-0000-4000-8000-00000000000' || n)::uuid $$;
create function pg_temp.at(n int) returns timestamptz language sql stable as $$ select date_trunc('hour', now()) - interval '1 day' + n * interval '1 hour' + interval '0.123456 seconds' $$;
create function pg_temp.new_sheet(n int, r text) returns text language sql stable as $$
  select format('insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on, draft)
    values (%L, %L, ''B10 Joiner'', %L, %L, %L, %L, ''{"requests": []}'') returning ''saved''',
    pg_temp.s(n), 'b10.j' || n || '@kigantoglobal.test', r, (select id from public.departments where code = 'social_media'),
    'a0000000-0000-4000-8000-000000000003', work.local_date(now()) + 20) $$;
create function pg_temp.create_(n int, v timestamptz) returns text language sql immutable as $$
  select format('select coalesce(public.create_joiner(%L, %L, ''{}'')::text, ''sent'')', pg_temp.s(n), v) $$;
create function pg_temp.decide(n int, v timestamptz, yes boolean) returns text language sql immutable as $$
  select format('select public.decide_joiner_setup(%L, %L, %L, ''Look at the manager'')', pg_temp.s(n), v, yes) $$;
-- What a refusal must leave as it was.
create function pg_temp.sheet(n int) returns text language sql stable as $$
  select concat_ws(' ', j.status, j.updated_at = pg_temp.at(1), coalesce(j.decision_note, '-'), (select count(*) from public.people p where p.work_email = j.work_email))
  from public.joiner_setups j where j.id = pg_temp.s(n) $$;

-- ---------------------------------------------------------------- shape
select is((select string_agg(p.oid::regprocedure::text, ', ' order by p.proname) from pg_proc p where p.proname in ('create_joiner', 'decide_joiner_setup')),
  'create_joiner(uuid,timestamp with time zone,jsonb), decide_joiner_setup(uuid,timestamp with time zone,boolean,text)',
  'one of each, and none without the version');
select is((select string_agg(p.pronargdefaults::text, ' ' order by p.proname) from pg_proc p where p.proname in ('create_joiner', 'decide_joiner_setup')),
  '1 1', 'only the private step and the note may be left out, never the version');
select is((select string_agg(concat_ws(' ', p.prosecdef, p.provolatile, p.proconfig::text, has_function_privilege('authenticated', p.oid, 'execute'), has_function_privilege('anon', p.oid, 'execute')), ' | ')
  from pg_proc p where p.proname in ('create_joiner', 'decide_joiner_setup')),
  't v {"search_path=public, pg_temp"} t f | t v {"search_path=public, pg_temp"} t f', 'who may call them, and as whom they run, is as before');

-- ---------------------------------------------------------------- Create
select is(pg_temp.as_(11, pg_temp.new_sheet(1, 'employee')), 'saved', 'HR fills a sheet for an employee');
update public.joiner_setups set updated_at = pg_temp.at(1) where id = pg_temp.s(1);
select is(pg_temp.as_(11, pg_temp.create_(1, pg_temp.at(0))), '55000', 'an older version is not created');
select is(pg_temp.as_(11, pg_temp.create_(1, null)), '55000', 'nor one that is not named');
select is(pg_temp.as_(11, pg_temp.create_(1, date_trunc('milliseconds', pg_temp.at(1)))), '55000', 'nor one cut to milliseconds');
select is(pg_temp.as_(1, pg_temp.create_(1, pg_temp.at(0))), '55000', 'the Founder, who creates every role at once, is asked the same');
select is(pg_temp.as_(9, pg_temp.create_(1, pg_temp.at(1))), '42501', 'the right version opens nothing to who may not create');
select is(pg_temp.sheet(1), 'draft t - 0', 'nothing was changed and nobody was made');
select is(pg_temp.as_(2, format('update public.joiner_setups set full_name = ''B10 Renamed'' where id = %L returning ''saved''', pg_temp.s(1))), 'saved', 'the Business Head changes the draft');
select is(pg_temp.as_(11, pg_temp.create_(1, pg_temp.at(1))), '55000', 'the version HR had open is another one now');
select matches(pg_temp.as_(2, pg_temp.create_(1, now())), '^[0-9a-f-]{36}$', 'the newest version is created, also right after the own save');
select is((select full_name from public.people where work_email = 'b10.j1@kigantoglobal.test'), 'B10 Renamed', 'as it was read');
select is(pg_temp.as_(11, pg_temp.create_(1, now())), '22023', 'a sheet that is no draft says so, as before');

-- ---------------------------------------------------------------- the approval
select is(pg_temp.as_(11, pg_temp.new_sheet(2, 'team_lead')), 'saved', 'HR fills a sheet for a Team Lead');
select is(pg_temp.as_(11, pg_temp.create_(2, now())), 'sent', 'and sends it: the version of the own save is the newest');
update public.joiner_setups set updated_at = pg_temp.at(0) where id = pg_temp.s(2);
select is(pg_temp.as_(2, format('select (public.joiner_sheet_review(%L) ->> ''version'')::timestamptz = %L::timestamptz', pg_temp.s(2), pg_temp.at(0))), 'true',
  'the window gets the version with the sheet, to the microsecond');
-- Window 1 stays open with this version; in window 2 the same person declines.
select is(pg_temp.as_(2, pg_temp.decide(2, pg_temp.at(0), false)), 'declined', 'the version that was read is declined');
select is(pg_temp.as_(2, pg_temp.decide(2, pg_temp.at(0), true)), '22023', 'the old window finds nothing waiting');
select is(pg_temp.as_(11, format('update public.joiner_setups set manager_id = %L where id = %L returning ''saved''', 'a0000000-0000-4000-8000-000000000002', pg_temp.s(2))), 'saved', 'HR changes the manager');
select is(pg_temp.as_(11, pg_temp.create_(2, now())), 'sent', 'and sends it again');
update public.joiner_setups set updated_at = pg_temp.at(1) where id = pg_temp.s(2);
select is(pg_temp.as_(2, pg_temp.decide(2, pg_temp.at(0), true)), '55000', 'the old window does not approve what was never read in it');
select is(pg_temp.as_(2, pg_temp.decide(2, pg_temp.at(0), false)) || ' ' || pg_temp.as_(2, pg_temp.decide(2, null, true)), '55000 55000', 'nor decline it, nor decide without a version');
select is(pg_temp.as_(9, pg_temp.decide(2, pg_temp.at(0), true)), '42501', 'who may not decide learns nothing about the version');
select is(pg_temp.sheet(2), 'submitted t - 0', 'it waits as before, and nobody was made');
select is((select count(*)::int from public.notifications where record_id = pg_temp.s(2) and recipient_id = 'a0000000-0000-4000-8000-000000000002' and done_at is null), 1, 'and the Business Head is still asked');
select is(pg_temp.as_(2, format('select public.decide_joiner_setup(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, true)', pg_temp.s(2))), 'created', 'the sheet read again is approved');
select is((select right(manager_id::text, 2) from public.people where work_email = 'b10.j2@kigantoglobal.test'), '02', 'with the manager that was read');

select * from finish();
rollback;

-- P5 loose ends A: the holiday list (20261226230000_37_holidays). Everyone reads it, HR writes it, a holiday can be taken
-- off the list, and one that has passed stays as it is. Fictional rows in a rolled-back transaction; every day is worked
-- out from today in India.
begin;
select plan(31);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- d(1) to d(5): Tuesday to Saturday of the week after next.
create function pg_temp.d(n int) returns date language sql stable as $$ select date_trunc('week', work.local_date(now())::timestamp)::date + 14 + n $$;
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if q ~* '^\s*select' then execute q into res; else execute q; end if;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- As each of the 14, always undone: 'ok', rows touched, or the SQLSTATE.
create function pg_temp.all14(q text) returns text language plpgsql as $$
declare
  c bigint;
  res text;
  o text[] := '{}';
begin
  for u in 1..14 loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(u), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      execute q;
      get diagnostics c = row_count;
      raise exception using errcode = 'XT003', message = c::text;
    exception when sqlstate 'XT003' then res := sqlerrm; when others then res := sqlstate;
    end;
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    o := o || res;
  end loop;
  return array_to_string(o, ' ');
end $$;
create function pg_temp.got(q text) returns text language plpgsql as $$ declare r text; begin execute q into r; return r; end $$;
create function pg_temp.remove(d date) returns text language sql stable as $$
  select format('select public.remove_holiday(%L, %L)', h.id, h.updated_at) from public.holidays h where h.day = d
$$;
delete from public.holidays where day between pg_temp.d(0) and pg_temp.d(6) or day between work.local_date(now()) - 1 and work.local_date(now());

-- ---- who
select is(pg_temp.all14(format('insert into public.holidays (day, name) values (%L, ''A'')', pg_temp.d(1))),
  '1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501', 'HR adds a holiday, nobody else (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.act(11, format('insert into public.holidays (day, name) values (%L, ''  Test day  ''), (%L, ''Other day'')', pg_temp.d(1), pg_temp.d(2))), 'ok', 'HR adds two');
select is((select name from public.holidays where day = pg_temp.d(1)), 'Test day', 'the name without spaces around it');
select is(pg_temp.all14(format('select 1 from public.holidays where day = %L', pg_temp.d(1))), '1 1 1 1 1 1 1 1 1 1 1 1 1 1', 'everyone reads it');
select is(pg_temp.all14(format('update public.holidays set name = ''B'' where day = %L', pg_temp.d(1))), '1 1 0 0 0 0 0 0 0 0 1 0 0 0', 'HR changes it (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.all14(pg_temp.remove(pg_temp.d(1))),
  '1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501', 'HR takes it off the list (P2-T11: the Founder and the Business Head too)');
select is(has_function_privilege('anon', 'public.remove_holiday(uuid, timestamptz)', 'execute'), false, 'nobody without a session does');

-- ---- what it changes: working time counted from now on
select is(array[work.is_working_day(pg_temp.d(1)), work.is_working_day(pg_temp.d(3))], '{f,t}', 'a holiday is no working day');
select is(work.add_working_days(pg_temp.d(0), 1), pg_temp.d(3), 'one working day after the Monday is the Thursday: both holidays are skipped');
create temp table was as select id, updated_at from public.holidays where day = pg_temp.d(1);

-- ---- taking one off the list
select is(pg_temp.act(11, format('select public.remove_holiday(%L, %L)', (select id from was), now() - interval '1 day')),
  'P0001: This holiday was changed or removed after you opened the page.', 'one that changed in the meantime is left alone');
select is(pg_temp.act(11, pg_temp.remove(pg_temp.d(1))), '', 'HR removes the Tuesday');
select is(pg_temp.got(format('select count(*) || '' '' || (removed_at is not null) || '' '' || right(updated_by::text, 2) from public.holidays where day = %L group by removed_at, updated_by', pg_temp.d(1))),
  '1 true 11', 'the row stays, marked, with who did it (G-02)');
select is(pg_temp.all14(format('select 1 from public.holidays where day = %L', pg_temp.d(1))), '0 0 0 0 0 0 0 0 0 0 0 0 0 0', 'nobody signed in reads it any more');
select is(work.is_working_day(pg_temp.d(1)), true, 'and it is a working day again');
select is(work.add_working_days(pg_temp.d(0), 1), pg_temp.d(1), 'also when due days are counted');
select is((select count(*)::int from public.audit_log a where a.table_name = 'holidays' and a.record_id = (select id from was) and a.after ->> 'removed_at' is not null), 1, 'the audit log has the removal');
select is(pg_temp.act(11, format('select public.remove_holiday(%L, %L)', (select id from was), now())), 'P0001: This holiday was changed or removed after you opened the page.', 'twice: refused');
select is(pg_temp.act(11, format('update public.holidays set day = %L where day = %L', pg_temp.d(1), pg_temp.d(2))),
  'P0001: A holiday on this day was taken off the list before. Add that day, and remove this one.', 'another holiday is not moved onto a removed day');

-- ---- adding the day again
select is(pg_temp.all14(format('insert into public.holidays (day, name) values (%L, ''Back'')', pg_temp.d(1))),
  '0 0 42501 42501 42501 42501 42501 42501 42501 42501 0 42501 42501 42501', 'nobody but HR brings it back (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.act(11, format('insert into public.holidays (day, name) values (%L, ''Back'')', pg_temp.d(1))), 'ok', 'HR adds the day again');
select is(pg_temp.got(format('select string_agg((id = %L)::text || '' '' || name || '' '' || (removed_at is null), '','') from public.holidays where day = %L', (select id from was), pg_temp.d(1))),
  'true Back true', 'the same row, with the new name');
select matches(pg_temp.act(11, format('insert into public.holidays (day, name) values (%L, ''Twice'')', pg_temp.d(1))), '^23505', 'a day that is on the list is not added twice');

-- ---- what is refused
insert into public.holidays (day, name, added_at) values (work.local_date(now()) - 1, 'Yesterday', now() - interval '7 days 1 minute');
select is(array[pg_temp.act(11, format('update public.holidays set name = ''X'' where day = %L', work.local_date(now()) - 1)),
                pg_temp.act(11, pg_temp.remove(work.local_date(now()) - 1))],
  array['P0001: This holiday has passed, so it stays as it is.', 'P0001: This holiday has passed and was added more than 7 days ago, so it stays as it is.'],
  'one that has passed is neither changed nor removed');
-- L-3: a past day that was added by mistake.
update public.holidays set added_at = now() - interval '7 days' where day = work.local_date(now()) - 1;
select is(pg_temp.all14(pg_temp.remove(work.local_date(now()) - 1)), '1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501', 'within 7 days of adding it HR removes one that has passed, nobody else (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.act(11, pg_temp.remove(work.local_date(now()) - 1)), '', 'it is off the list');
select is(work.is_working_day(work.local_date(now()) - 1) = (extract(isodow from work.local_date(now()) - 1) <> 7), true, 'and the day counts as a working day again, unless it is a Sunday');
update public.holidays set created_at = now() - interval '60 days' where day = work.local_date(now()) - 1;
select is(pg_temp.act(11, format('insert into public.holidays (day, name, added_at) values (%L, ''Again'', ''2020-01-01'')', work.local_date(now()) - 1))
          || ' ' || pg_temp.got(format('select added_at = now() from public.holidays where day = %L', work.local_date(now()) - 1)), 'ok true',
  'put back, it counts as added now, whatever was sent, so a second mistake can be undone too');
delete from public.holidays where day = work.local_date(now()) - 1;
insert into public.holidays (day, name, added_at) values (work.local_date(now()) - 1, 'Yesterday', now() - interval '8 days');
select is(pg_temp.act(11, format('update public.holidays set day = %L where day = %L', work.local_date(now()) - 2, pg_temp.d(2))),
  'P0001: The new day has passed already. Choose a day from today on.', 'and none is moved into the past');
select is(array[pg_temp.act(11, format('insert into public.holidays (day, name) values (%L, ''X'')', date_trunc('year', work.local_date(now())::timestamp)::date - 1)),
                pg_temp.act(11, format('insert into public.holidays (day, name) values (%L, ''X'')', work.local_date(now()) + 4100)),
                pg_temp.act(11, format('insert into public.holidays (day, name) values (%L, ''  '')', pg_temp.d(4)))],
  array['P0001: This day is in an earlier year. Check the year.', 'P0001: This day is more than ten years ahead. Check the year.',
        'P0001: Give the holiday a name of at most 100 characters.'], 'a wrong year and an empty name are refused');
select is(array[pg_temp.act(11, format('update public.holidays set removed_at = now() where day = %L', pg_temp.d(2))),
                pg_temp.act(11, format('insert into public.holidays (day, name, removed_at) values (%L, ''X'', now())', pg_temp.d(4)))],
  array_fill('42501: A holiday is taken off the list on the Holidays page.'::text, array[2]), 'nobody types the mark, HR included');

-- ---- every function that reads the list leaves the removed ones out, also one a later task adds
select is_empty($$ select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.prokind = 'f' and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\_temp%'
    and p.prosrc like '%public.holidays%' and p.prosrc not like '%removed_at is null%' and p.oid <> 'private.holiday_back()'::regprocedure $$,
  'each reader of public.holidays asks for removed_at is null (holiday_back looks for the removed ones)');
select * from finish();
rollback;

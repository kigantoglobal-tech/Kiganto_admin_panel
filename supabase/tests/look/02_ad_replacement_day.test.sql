-- P5-GLUE: the day "Ask Studio to replace" fills in (20261228083000_52_ad_replacement_day). Fictional rows, rolled back.
begin;
select plan(9);
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.due(n int) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'), 'role', 'authenticated')::text, true);
  set local role authenticated;
  select coalesce(public.ad_replacement_due()::text, 'none') into v;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;

-- March 2031 has no holiday in the seed: the 3rd is a Monday. Sunday is off for everybody; Saturday as the panel's default says.
update public.holidays set removed_at = now() where day between '2031-03-01' and '2031-03-31';
select is((select value from public.settings where key = 'creative_replacement_working_days'), '5'::jsonb, 'the setting: 5 working days, as decided');
select is(private.ad_replacement_day('2031-03-03'), work.add_working_days('2031-03-03', 5), 'as the working-day helper and the KPI STU-08 count');
select cmp_ok(private.ad_replacement_day('2031-03-05'), '>=', '2031-03-05'::date + 6, 'over a weekend: the days off do not count');
select ok(work.is_working_day(private.ad_replacement_day('2031-03-08')) and work.is_working_day(private.ad_replacement_day('2031-03-09')), 'asked on a weekend: it still ends on a working day');
create temp table before as select private.ad_replacement_day('2031-03-03') as day;
insert into public.holidays (day, name) values ('2031-03-05', 'GLUE holiday');
select is(private.ad_replacement_day('2031-03-03'), work.add_working_days((select day from before), 1), 'a holiday on the way: one working day later');
update public.settings set value = '2' where key = 'creative_replacement_working_days';
select is(private.ad_replacement_day('2031-03-03'), '2031-03-06'::date, 'the setting counts: 2 days from Monday, with Wednesday a holiday, is Thursday');

select is((select array_agg(n order by n) from generate_series(1, 14) n where pg_temp.due(n) = private.ad_replacement_day(private.today())::text), '{1,2,3,4,8,9,10}'::int[],
  'from today in India: the roles that ask Studio');
select is((select string_agg(distinct pg_temp.due(n), ' ') from unnest('{5,6,7,11,12,13,14}'::int[]) n), 'none', 'sales, HR, talent, finance and the Portal Admin: nothing');
select ok(not has_function_privilege('anon', 'public.ad_replacement_due()', 'execute') and not has_function_privilege('authenticated', 'private.ad_replacement_day(date)', 'execute'),
  'visitors ask nothing, and nobody the inner function');
select * from finish();
rollback;

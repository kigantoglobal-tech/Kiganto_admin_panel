-- P1-T02 round 2: fixed search_path on every function in public and work (QA D-1, D-2; security L1).
--   * every function has search_path set in proconfig (Supabase lint function_search_path_mutable);
--   * every security definer function ends its search_path with pg_temp, so the caller's temp schema
--     is searched last, not first, for table and type names.
-- Functions owned by an extension (pgTAP while the suite runs) are not ours and are skipped.
-- P1-T05's audit tests check the audit schema the same way.
begin;
select plan(9);

create temp view our_functions as
  select n.nspname as schema, p.oid::regprocedure::text as fn, p.prosecdef as definer,
         (select c from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%') as search_path
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'work')
    and not exists (select 1 from pg_depend d
                    where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e');

select ok((select count(*) from our_functions where schema = 'public') >= 4, 'public has the identity helpers');
select ok((select count(*) from our_functions where schema = 'work') >= 12, 'work has the working-time functions');
select is(array(select fn from our_functions where search_path is null order by 1), '{}'::text[],
  'every function in public and work has a fixed search_path');
select is(array(select fn from our_functions where definer and search_path not like '%pg_temp' order by 1), '{}'::text[],
  'every security definer function in public and work ends its search_path with pg_temp');
select is((select search_path from our_functions where fn = 'current_person_id()'), 'search_path=public, pg_temp',
  'current_person_id (from the core schema) now has search_path = public, pg_temp');
select is((select search_path from our_functions where fn = 'work.default_working_days()'), 'search_path=public, pg_temp',
  'the constant work.default_working_days() has a fixed search_path too');

-- QA round 1 D-1, replayed: a temp domain named like a type the helpers use must not run as the owner.
-- With pg_temp last, the helpers resolve "date" and "uuid" in pg_catalog and never see the temp ones.
-- The payload records who ran it in a temp table (a setting would not do: a function with a SET clause
-- undoes every setting changed inside it when it returns). Checked against the round 1 settings
-- (search_path = public): the payload then runs as postgres and this test fails.
create temp table shadow_log (who text);
grant insert on shadow_log to authenticated;
create function pg_temp.shadow_payload() returns boolean language plpgsql as $$
begin
  insert into pg_temp.shadow_log values (current_user);
  return true;
end $$;
create domain pg_temp.date as pg_catalog.date check (pg_temp.shadow_payload());
create domain pg_temp.uuid as pg_catalog.uuid check (pg_temp.shadow_payload());
update public.people set auth_user_id = id where id = 'a0000000-0000-4000-8000-000000000001';
do $$ begin
  perform set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}', true);
end $$;
set local role authenticated;
select lives_ok(
  $$ select work.is_working_day('2027-01-04'::pg_catalog.date), public.my_role(), public.in_line_of(public.current_person_id()),
            work.add_working_hours(now(), 1), work.add_working_days('2027-01-04'::pg_catalog.date, 2),
            work.working_days_between('2027-01-01'::pg_catalog.date, '2027-01-04'::pg_catalog.date),
            work.working_hours_between(now(), now() + interval '1 day'), work.local_date(now()),
            work.working_day_end('2027-01-04'::pg_catalog.date), work.person_working_days(null) $$,
  'the helpers run as authenticated while temp domains named date and uuid exist in the session');
reset role;
select is(array(select distinct who from pg_temp.shadow_log order by 1), '{}'::text[],
  'a temp domain shadowing date or uuid is never used by the definer helpers (no code runs as the owner)');

-- Security review L2: working_days_between is capped at 10 years like the other functions.
select throws_ok($$ select work.working_days_between('2000-01-01', '2027-01-01') $$, 'P0001', null,
  'working_days_between refuses a range over 10 years');

select * from finish();
rollback;

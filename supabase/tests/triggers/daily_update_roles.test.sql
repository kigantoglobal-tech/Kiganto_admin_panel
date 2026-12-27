-- P5 loose ends C: who writes daily updates (20261226242000_07f_daily_update_roles; docs/02 F10, docs/04 §3). For each of
-- the 14 roles four things are asked, and they agree: it can owe one, it may write one, it is reminded, its missing one
-- raises the alert. The page's own rule (updates/_lib/access.ts) is compared with the same list in updates-lib.test.ts.
begin;
select plan(12);
-- This file is about the rules, not about today's defaults: it brings its own times.
update public.settings s set value = v.value::jsonb from (values ('daily_update_cutoff', '"19:00"'),
  ('daily_update_reminder', '"18:00"')) v(key, value) where s.key = v.key;
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.as_person(n int, q text) returns text language plpgsql as $$
declare
  c int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics c = row_count;
  exception when others then
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    return sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return c::text;
end $$;
-- A Wednesday that is nobody's holiday or leave, far from the seed.
create temp table t as select '2031-06-18'::date as day;
delete from public.holidays where day between '2031-06-01' and '2031-06-30';
create function pg_temp.at(v text) returns timestamptz language sql stable as $$ select ((select day from t)::text || ' ' || v || '+05:30')::timestamptz $$;

select is((select string_agg(r.role::text, ' ' order by r.role) from public.role_profiles r where not r.daily_update_required),
  'founder business_head portal_admin', 'the profiles: the Founder, the Business Head (Q-12) and the Portal Admin (docs/04 §3) need not write one');
select is((select count(*)::int from public.role_profiles r, jsonb_array_elements(r.get_started_steps) s
           where s ->> 'code' = 'first_update' and not r.daily_update_required), 0, 'and get no step "Write your first daily update"');

-- HR ticks "daily update" for everyone: the four that write none need not, the rest owe one.
update public.people set daily_update_required = true where id in (select pg_temp.p(n) from generate_series(1, 14) n);
create temp table asked as
select n, (select p.role::text from public.people p where p.id = pg_temp.p(n)) as role,
       (select p.daily_update_required from public.people p where p.id = pg_temp.p(n)) as owes,
       pg_temp.as_person(n, format('insert into public.daily_updates (person_id, work_date, completed) values (%L, %L, ''LC'')', pg_temp.p(n), (select day from t))) = '1' as writes
from generate_series(1, 14) n;
delete from public.daily_updates where work_date = (select day from t);
create temp table told as select private.send_update_reminders(pg_temp.at('18:30')) as n;
create temp table late as select h.record_id from alerts.rule_daily_update_missing(pg_temp.at('20:00')) h
  where h.dedupe_key like '%:' || (select day from t);
create temp table agree as
select a.role, a.owes, a.writes,
       exists (select 1 from public.notifications x where x.recipient_id = pg_temp.p(a.n) and x.kind = 'daily_update_reminder'
                 and x.link_query = 'view=mine&date=' || (select day from t)) as reminded,
       exists (select 1 from late l where l.record_id = pg_temp.p(a.n)) as alerted
from asked a;
select is_empty($$ select * from agree where not (owes = writes and writes = reminded and reminded = alerted) $$,
  'for each of the 14 roles: owes one, may write one, is reminded, and is reported when it is missing, are the same');
select is((select string_agg(role, ' ') from agree where not writes), 'portal_admin', 'only the Portal Admin has none of the four');
select is((select count(*)::int from agree), 14, 'all 14 were asked');

-- ---- every way a role changes
update public.people set role = 'portal_admin' where id = pg_temp.p(10);
select is((select daily_update_required from public.people where id = pg_temp.p(10)), false, 'who becomes Portal Admin owes none any more, whatever was ticked');
update public.people set role = 'employee' where id = pg_temp.p(10);
select is((select daily_update_required from public.people where id = pg_temp.p(10)), true, 'and owes one again with a role that does');
insert into public.people (id, work_email, full_name, role, unit_id, daily_update_required)
select 'c5000000-0000-4000-8000-000000000002', 'lc.admin@kigantoglobal.test', 'LC Admin', 'portal_admin', u.id, true from public.business_units u where u.code = 'shared';
select is((select daily_update_required from public.people where id = 'c5000000-0000-4000-8000-000000000002'), false, 'nor does one who is added, by a file or by hand');
update public.role_profiles set daily_update_required = true where role = 'portal_admin';
select is((select daily_update_required from public.role_profiles where role = 'portal_admin'), false, 'nor can the role profile ask for it');

-- ---- past the page
insert into public.daily_updates (id, person_id, work_date, completed) values ('c5000000-0000-4000-8000-000000000003', pg_temp.p(14), '2031-06-02', 'Before');
select is(pg_temp.as_person(14, $q$ update public.daily_updates set completed = 'After' where id = 'c5000000-0000-4000-8000-000000000003' $q$), '0',
  'the Portal Admin changes none, by a direct call either');
select is(pg_temp.as_person(14, $q$ select 1 from public.daily_updates where id = 'c5000000-0000-4000-8000-000000000003' $q$), '1',
  'but still reads what they wrote before');
select is(pg_temp.as_person(1, format('insert into public.daily_updates (person_id, work_date, completed) values (%L, ''2031-06-03'', ''LC'')', pg_temp.p(1))), '1',
  'the Founder need not, and may');
select * from finish();
rollback;

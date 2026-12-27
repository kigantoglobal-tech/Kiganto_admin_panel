-- P4-T01: who reads a KPI measurement (docs/04 §3: can_see_kpi_scope, and HR none made of money), that nobody signed in writes one
-- or runs the engine, and that the records behind a number show only what the reader may open. The 14 seeded
-- users; fixtures are rolled back.
begin;
select plan(37);

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users select n, who, ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid
from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin}'::text[]) with ordinality u(who, n);

-- As rls/20_management: signs in, runs, always undoes; the number of rows, or the SQLSTATE.
create function pg_temp.run_as(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    raise exception using errcode = 'XT003', message = n::text;
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(pg_temp.run_as(u.id, q), ' ' order by u.n) from pg_temp.users u $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.unit(c text) returns uuid language sql stable as $$ select id from public.business_units where code = c $$;
create function pg_temp.m(n int) returns uuid language sql immutable as $$ select ('40100000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;

select is(array(select p.role::text from users u join public.people p on p.id = u.id order by u.n),
  '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance,portal_admin}'::text[],
  'the 14 seeded users hold the 14 roles, in this order in every line below');

-- A measurement for each kind of subject, each counted from all 40 seeded tasks (OPS-04), and two from the six
-- brands and the eight deals.
insert into public.kpi_measurements (id, kpi_code, subject_type, subject_id, period_start, period_end, numerator, actual_value, source_record_ids, data_complete)
select pg_temp.m(n), 'OPS-04', t, s, '2025-03-03', '2025-03-09', 40, 40, (select array_agg(id) from public.tasks), true
from (values (1, 'company', null::uuid), (2, 'person', 'a0000000-0000-4000-8000-000000000001'::uuid), (3, 'person', 'a0000000-0000-4000-8000-000000000004'),
             (4, 'unit', pg_temp.unit('agency')), (5, 'unit', pg_temp.unit('tech')), (6, 'department', pg_temp.dept('social_media')),
             (7, 'department', pg_temp.dept('studio')), (8, 'person', 'a0000000-0000-4000-8000-000000000010'), (9, 'person', 'a0000000-0000-4000-8000-000000000006')) v(n, t, s);
insert into public.kpi_measurements (id, kpi_code, subject_type, subject_id, period_start, period_end, numerator, actual_value, source_record_ids, data_complete)
values (pg_temp.m(10), 'FND-03', 'unit', pg_temp.unit('agency'), '2025-03-03', '2025-03-09', 6, 6, (select array_agg(id) from public.brands), true),
       (pg_temp.m(11), 'FND-04', 'company', null, '2025-03-03', '2025-03-09', 1, 1, (select array_agg(id) from public.opportunities), true),
       (pg_temp.m(12), 'ADS-02', 'department', pg_temp.dept('performance_ads'), '2025-03-03', '2025-03-09', 1, 1, null, true),
       (pg_temp.m(13), 'ADS-03', 'department', pg_temp.dept('performance_ads'), '2025-03-03', '2025-03-09', 1, 1, null, true),
       (pg_temp.m(14), 'ADS-04', 'department', pg_temp.dept('performance_ads'), '2025-03-03', '2025-03-09', 1, 1, null, true),
       (pg_temp.m(15), 'ADS-05', 'department', pg_temp.dept('performance_ads'), '2025-03-03', '2025-03-09', 1, 1, null, true),
       (pg_temp.m(16), 'ADS-06', 'department', pg_temp.dept('performance_ads'), '2025-03-03', '2025-03-09', 1, 1, null, true),
       (pg_temp.m(17), 'SAL-06', 'company', null, '2025-03-01', '2025-03-31', 1, 1, null, true);
update public.kpi_measurements set breakdown = '[{"by": "health", "key": "red", "num": 1, "den": 6}]' where id in (pg_temp.m(1), pg_temp.m(10), pg_temp.m(11));
insert into public.kpi_targets (id, kpi_code, scope_type, scope_id, period_type, target_value, effective_from) values
  (pg_temp.m(21), 'FND-04', 'company', null, 'week', 1, '2025-01-01'), (pg_temp.m(22), 'FND-03', 'company', null, 'week', 1, '2025-01-01'),
  (pg_temp.m(23), 'ADS-05', 'department', pg_temp.dept('performance_ads'), 'month', 1, '2025-01-01');

-- ---- who reads a measurement (docs/04) ---------------------------------------------------------------------
create function pg_temp.readers(n int) returns text language sql as $$
  select pg_temp.matrix(format('select id, actual_value from public.kpi_measurements where id = %L', pg_temp.m(n))) $$;
--                                     founder bh dmh oh hos exec ops am tl emp hr talent fin admin
select is(pg_temp.readers(1), '1 1 0 0 0 0 0 0 0 0 1 0 0 0', 'company: the Founder, the Business Head and HR');
select is(pg_temp.readers(2), '1 1 0 0 0 0 0 0 0 0 1 0 0 0', 'the Founder''s scorecard: the same three');
select is(pg_temp.readers(3), '1 1 0 1 0 0 0 0 0 0 1 0 0 0', 'the Operations Head''s: also themself');
select is(pg_temp.readers(4), '1 1 1 1 0 0 0 0 0 0 1 0 0 0', 'the Agency unit: also the Digital Marketing Head and the Operations Head');
select is(pg_temp.readers(5), '1 1 0 1 0 0 0 0 0 0 1 0 0 0', 'the Tech unit: also the Operations Head');
select is(pg_temp.readers(6), '1 1 1 1 0 0 0 0 1 0 1 0 0 0', 'the Social media department: also its Team Lead, the DMH and the Operations Head');
select is(pg_temp.readers(7), '1 1 0 1 0 0 0 0 0 0 1 0 0 0', 'the Studio department: also the Operations Head');
select is(pg_temp.readers(8), '1 1 1 0 0 0 0 0 1 1 1 0 0 0', 'an employee''s scorecard: themself and their line');
select is(pg_temp.readers(9), '1 1 0 0 1 1 0 0 0 0 1 0 0 0', 'a sales executive''s: themself, the Head of Sales and up');

-- ---- money (review M-5; the coordinator's choice): HR reads no KPI made of money ---------------------------
select is((select array_agg(d.code order by d.code) from public.kpi_definitions d where d.unit = 'inr'), '{ADS-03,ADS-04,FND-04,SAL-06}'::text[], 'the KPIs in rupees; ADS-02 and ADS-05 are ratios of rupees');
select is(pg_temp.readers(11), '1 1 0 0 0 0 0 0 0 0 0 0 0 0', 'FND-04, the value of all open deals: not HR');
select is(pg_temp.readers(17), '1 1 0 0 0 0 0 0 0 0 0 0 0 0', 'SAL-06, the revenue booked: not HR');
select is(array(select pg_temp.readers(n) from generate_series(12, 15) n order by n), array_fill('1 1 1 1 0 0 0 0 0 0 0 0 0 0'::text, array[4]), 'ADS-02 to ADS-05, ad money: not HR; the DMH and the Operations Head, who oversee it');
select is(pg_temp.readers(16), '1 1 1 1 0 0 0 0 0 0 1 0 0 0', 'ADS-06, a rate: HR too');
create function pg_temp.targets(n int) returns text language sql as $$ select pg_temp.matrix(format('select target_value from public.kpi_targets where id = %L', pg_temp.m(n))) $$;
select is(array[pg_temp.targets(21), pg_temp.targets(22), pg_temp.targets(23)], '{1 1 0 0 0 0 0 0 0 0 0 0 0 0,1 1 0 0 0 0 0 0 0 0 1 0 0 0,1 1 1 1 0 0 0 0 0 0 0 0 0 0}'::text[], 'targets: the same rule');
select is(array[pg_temp.matrix('select breakdown from public.kpi_measurements where breakdown is not null and kpi_code = ''FND-04'''), pg_temp.matrix('select breakdown from public.kpi_measurements where breakdown is not null and kpi_code = ''FND-03''')],
  '{1 1 0 0 0 0 0 0 0 0 0 0 0 0,1 1 1 1 0 0 0 0 0 0 1 0 0 0}'::text[], 'a breakdown is read with its number, by nobody else');
select is(pg_temp.matrix($$select 1 from (values (public.can_see_kpi('FND-04', 'company', null))) v(x) where x$$) || ' / ' || pg_temp.matrix($$select 1 from (values (public.can_see_kpi('FND-03', 'company', null))) v(x) where x$$),
  '1 1 0 0 0 0 0 0 0 0 0 0 0 0 / 1 1 0 0 0 0 0 0 0 0 1 0 0 0', 'can_see_kpi says the same');
select ok(not has_function_privilege('anon', 'public.can_see_kpi(text, text, uuid)', 'EXECUTE'), 'and anon cannot ask');

-- ---- the records behind it -----------------------------------------------------------------------------------
create function pg_temp.refused() returns text language sql as $$ select btrim(repeat('42501 ', 14)) $$;
select is(pg_temp.matrix('select source_record_ids from public.kpi_measurements'), pg_temp.refused(), 'source_record_ids: nobody signed in reads the list itself');
select is(pg_temp.matrix('select * from public.kpi_measurements'), pg_temp.refused(), 'nor with select *: the page names its columns');
select is(pg_temp.matrix($$select 1 from public.kpi_measurements where source_record_ids && '{a0000000-0000-4000-8000-000000000001}'$$), pg_temp.refused(), 'nor by filtering on it');
create function pg_temp.opened(n int) returns text language sql as $$
  select pg_temp.matrix(format('select * from public.kpi_measurement_records(%L)', pg_temp.m(n))) $$;
-- What each user may open, by the tables' own policies.
create function pg_temp.may_open(p_m int, p_table text) returns text language sql as $$
  select string_agg(case when pg_temp.run_as(u.id, format('select id from public.kpi_measurements where id = %L', pg_temp.m(p_m))) = '1'
                         then pg_temp.run_as(u.id, format('select id from public.%I', p_table)) else '0' end, ' ' order by u.n) from pg_temp.users u $$;
select is(pg_temp.opened(1), '40 40 0 0 0 0 0 0 0 0 4 0 0 0', 'the company row: the Founder and the Business Head open the 40 tasks; HR reads the number, and opens only the 4 tasks HR may open anyway');
select is(array(select pg_temp.opened(n) from generate_series(1, 9) n order by n), array(select pg_temp.may_open(n, 'tasks') from generate_series(1, 9) n order by n),
  'for each of the 14 roles and each kind of subject: exactly the tasks their own policies let them open, when they read the measurement');
select is(pg_temp.opened(6), '40 40 16 17 0 0 0 0 20 0 4 0 0 0', 'the Social media row: the DMH opens 16 of the 40 tasks, the Operations Head 17, the Team Lead 20');
select is(pg_temp.opened(10), pg_temp.may_open(10, 'brands'), 'brands: the same');
select is(pg_temp.opened(11), pg_temp.may_open(11, 'opportunities'), 'deals: the same');
select is(pg_temp.matrix($$select * from public.kpi_measurement_records('40100000-0000-4000-8000-000000000099')$$), btrim(repeat('0 ', 14)), 'an id that is no measurement: nothing');
create temp table opened_types on commit drop as select distinct unnest(r.records) as t from kpi.registry() r;
select is_empty($$ select t from pg_temp.opened_types where t <> 'department' and t <> 'thread'
                   and not pg_get_functiondef('private.can_read_record_content(text, uuid)'::regprocedure) ~ ('when ''' || t || ''' then') $$,
  'every record type in the registry is one can_see_record knows');

-- ---- nobody signed in writes or runs ---------------------------------------------------------------------------
select is(pg_temp.matrix($$insert into public.kpi_measurements (kpi_code, subject_type, period_start, period_end, data_complete) values ('FND-01', 'company', '2025-03-03', '2025-03-09', true)$$),
  pg_temp.refused(), 'insert: refused for all 14');
select is(pg_temp.matrix('update public.kpi_measurements set actual_value = 100'), pg_temp.refused(), 'update: refused for all 14');
select is(pg_temp.matrix('delete from public.kpi_measurements'), pg_temp.refused(), 'delete: refused for all 14');
select is(array[pg_temp.matrix('select kpi.compute_all()'), pg_temp.matrix($$select kpi.compute('BH-03')$$), pg_temp.matrix('select private.schedule_kpi_job()'),
                pg_temp.matrix('select * from kpi.runs')], array_fill(pg_temp.refused(), array[4]), 'compute_all, compute, the job and the run log: refused for all 14');
select is_empty($$ select p.oid::regprocedure::text || ' ' || r from pg_proc p cross join unnest(array['public', 'anon', 'authenticated', 'service_role']) r
                   where p.pronamespace = 'kpi'::regnamespace
                     and case when r = 'public' then exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0)
                              else has_function_privilege(r, p.oid, 'EXECUTE') end $$, 'schema kpi: no function is executable by anyone but its owner, whoever adds it');
select is(array[has_schema_privilege('anon', 'kpi', 'USAGE'), has_schema_privilege('authenticated', 'kpi', 'USAGE'), has_schema_privilege('service_role', 'kpi', 'USAGE'),
                has_function_privilege('anon', 'public.kpi_measurement_records(uuid)', 'EXECUTE')], array[false, false, false, false],
  'no usage on schema kpi, and anon runs nothing');
select is_empty($$ select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'kpi'::regnamespace
                   and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%pg_temp') $$, 'every kpi function sets its search_path, pg_temp last');
select is((select array_agg(c.relname::text) from pg_class c where c.relnamespace = 'kpi'::regnamespace and c.relkind = 'r' and not c.relrowsecurity), null,
  'kpi.runs has row level security on');

select * from finish();
rollback;

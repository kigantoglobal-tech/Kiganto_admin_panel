-- P4-T01: the KPI engine: periods, the registry, the roll-up, the writer, safe re-runs, snapshots, targets, a KPI
-- that fails, the nightly job and its running time. The value of each KPI is in 02_management_kpis.
-- Fixtures are fictional and rolled back.
begin;
select plan(66);
-- This file is about the rules, not about today's defaults: it brings its own times.
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}')) v(key, value) where s.key = v.key;

create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('p4t01e:' || p)::uuid $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.at(p text) returns timestamptz language sql immutable as $$ select ('2025-' || p || '+05:30')::timestamptz $$;
-- Every measurement except the two times of the run, in a fixed order.
create function pg_temp.fingerprint() returns text language sql stable as $$
  select md5(string_agg((to_jsonb(m) - 'computed_at' - 'updated_at')::text, '|' order by m.id)) from public.kpi_measurements m $$;
create function pg_temp.row_of(p_code text, p_start date) returns text language sql stable as $$
  select m.period_end || ' ' || coalesce(trim_scale(m.numerator)::text, '-') || '/' || coalesce(trim_scale(m.denominator)::text, '-') || ' '
         || coalesce(trim_scale(m.actual_value)::text, '-') || ' target ' || coalesce(trim_scale(m.target_value)::text, '-') || ' '
         || case when m.data_complete then 'complete' else 'incomplete' end
  from public.kpi_measurements m where m.kpi_code = p_code and m.period_start = p_start and m.subject_type = 'company' $$;

-- ---- periods -------------------------------------------------------------------------------------------
select is(array(select (kpi.period_of(c::public.period_type, d::date))::text
                from (values (1, 'day', '2025-03-09'), (2, 'week', '2025-03-09'), (3, 'week', '2025-03-10'), (4, 'week', '2025-01-01'),
                             (5, 'month', '2024-02-29'), (6, 'month', '2025-12-31'), (7, 'quarter', '2025-05-15'), (8, 'cycle', '2025-12-31')) v(n, c, d) order by n),
  '{"(2025-03-09,2025-03-09)","(2025-03-03,2025-03-09)","(2025-03-10,2025-03-16)","(2024-12-30,2025-01-05)","(2024-02-01,2024-02-29)","(2025-12-01,2025-12-31)","(2025-04-01,2025-06-30)","(2025-10-01,2025-12-31)"}'::text[],
  'periods: a week is Monday to Sunday, also across a year; a month and a quarter are calendar ones; a cycle is a quarter');
select is(array[kpi.day_start('2025-03-03'), kpi.day_end('2025-03-03')], array['2025-03-02 18:30+00', '2025-03-03 18:30+00']::timestamptz[],
  'a day runs from midnight to midnight in India (G-09)');

-- Working hours on given weekdays (BH-04), against P1-T02's by person, which now calls it.
select is(array[work.add_working_hours_on(pg_temp.at('03-07 16:30'), 4, '{1,2,3,4,5,6}'), work.add_working_hours_on(pg_temp.at('03-07 16:30'), 4, '{1,2,3,4,5}'), work.add_working_hours(pg_temp.at('03-07 16:30'), 4)],
  array[pg_temp.at('03-08 11:30'), pg_temp.at('03-10 11:30'), pg_temp.at('03-08 11:30')], 'Friday 16:30 plus 4 working hours: Saturday, or Monday without Saturdays');
select throws_ok($$ select work.add_working_hours_on(now(), 4, '{}') $$, 'P0001', null, 'no weekday at all is an error, not an endless loop');

-- ---- registry ------------------------------------------------------------------------------------------
select is_empty($$ select r.code from kpi.registry() r group by r.code having count(*) > 1 $$, 'registry: every code once');
select is_empty($$ select r.code from kpi.registry() r where not exists (select 1 from public.kpi_definitions d where d.code = r.code) $$,
  'registry: every code is in the catalogue');
select is_empty($$ select r.code from kpi.registry() r
                   where to_regprocedure(format('kpi.%I(date, date)', kpi.function_of(r.code))) is null $$, 'registry: every code has its function kpi.<code>(date, date)');
select is_empty($$ select r.code from kpi.registry() r where coalesce(cardinality(r.records), 0) = 0 or btrim(coalesce(r.measures, '')) = '' or r.snapshot is null $$,
  'registry: every row names its record types and what it measures');
select is_empty($$ select d.code from public.kpi_definitions d
                   where d.role in ('founder', 'business_head', 'digital_marketing_head', 'operations_head')
                     and not exists (select 1 from kpi.registry() r where r.code = d.code) $$,
  'every KPI of the Founder, Business Head, Digital Marketing Head and Operations Head is registered');
select is((select count(*)::int from kpi.registry_management()), 26, 'registry_management: the 26 KPIs of the four roles');

-- ---- roll-up -------------------------------------------------------------------------------------------
create temp table f on commit drop as
  select array[row(1, 2, false, null, null, null, array[pg_temp.i('a')], null)::kpi.fact,
               row(9, 98, false, null, null, null, array[pg_temp.i('b'), pg_temp.i('a')], null)::kpi.fact] as facts;
select is((select r.actual_value from f, kpi.rollup(f.facts, 'pct', true, kpi.company()) r), 10.00,
  'roll-up: 1 of 2 and 9 of 98 is 10 of 100, 10 percent; the average of the two would be 29.6 (G-11)');
select is((select r.actual_value from f, kpi.rollup(f.facts, 'ratio', true, kpi.company()) r), 0.1000, 'roll-up: the same as a ratio');
select is((select r.source_record_ids from f, kpi.rollup(f.facts, 'pct', true, kpi.company()) r),
  array(select x from unnest(array[pg_temp.i('a'), pg_temp.i('b')]) x order by 1), 'roll-up: each record once, sorted');
select throws_ok($$ select * from kpi.rollup(null, 'average', true, kpi.company()) $$, '22023', null, 'roll-up: there is no average');
select throws_ok($$ select * from kpi.rollup(array[row(1, 1, false, null, null, null, null, '{"brand:Urban Threads": 1}')::kpi.fact], 'pct', true, kpi.company(), '{health:green}') $$,
  '22023', null, 'roll-up: a split has the fixed keys only');
select is(array[kpi.breakdown_ok(null), kpi.breakdown_ok('[{"by": "stage_value", "key": "c1", "num": 5, "den": 6, "unit": "inr"}]'), kpi.breakdown_ok('[{"by": "brand", "key": "Urban Threads", "num": 5}]'),
                kpi.breakdown_ok('[{"by": "health", "key": "red", "num": 5, "note": "x"}]'), kpi.breakdown_ok('[{"by": "health", "key": "red"}]'), kpi.breakdown_ok('{"by": "health"}')],
  '{t,t,f,f,f,f}'::boolean[], 'a breakdown holds fixed words and numbers: no name, no other field');
select throws_ok($$ select kpi.write_rows('BH-03', 'week', '2025-03-03', '2025-03-09',
    array[row('company', null, 1, 1, 1, '{}', true, '[{"by": "brand", "key": "Urban Threads", "num": 5}]')::kpi.result], false) $$, '22023', null, 'and the writer refuses any other');

-- ---- one KPI, written twice ----------------------------------------------------------------------------
set local session_replication_role = replica;
insert into public.handoffs (id, from_department_id, to_department_id, due_on, status, accepted_at, created_at)
select pg_temp.i(c), pg_temp.dept('social_media'), pg_temp.dept('studio'), d::date, s::public.handoff_status, pg_temp.at(a), pg_temp.at('02-28 10:00')
from (values ('H1', '2025-03-04', 'accepted', '03-04 10:00'), ('H2', '2025-03-05', 'accepted', '03-07 10:00'),
             ('H3', '2025-03-06', 'requested', null), ('H4', '2025-03-09', 'accepted', '03-08 10:00')) v(c, d, s, a);
set local session_replication_role = origin;

select is(kpi.compute('BH-03', '2025-03-05'), 2, 'compute: two rows, the company and the Business Head');
select is(pg_temp.row_of('BH-03', '2025-03-03'), '2025-03-09 2/4 50 target - complete', 'compute: the whole week that holds the day: 2 of 4');
select is((select m.source_record_ids from public.kpi_measurements m where m.kpi_code = 'BH-03' and m.subject_type = 'company'),
  array(select pg_temp.i(x) from unnest('{H1,H2,H3,H4}'::text[]) x order by 1), 'compute: with the records it counted');
create temp table before on commit drop as select pg_temp.fingerprint() as f;
select is(kpi.compute('BH-03', '2025-03-09'), 2, 'compute again, from another day of the week');
select is(pg_temp.fingerprint(), (select b.f from before b), 'a second run leaves the same rows, ids and numbers');
update public.handoffs set accepted_at = pg_temp.at('03-06 09:00'), status = 'accepted' where id = pg_temp.i('H3');
select lives_ok($$ select kpi.compute('BH-03', '2025-03-05') $$, 'a run after a late entry');
select is(pg_temp.row_of('BH-03', '2025-03-03'), '2025-03-09 3/4 75 target - complete', 'updates the row in place');
select is((select count(*)::int from public.kpi_measurements where kpi_code = 'BH-03'), 2, 'and adds none');
select is((select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()), 1, 'a hand run takes a lock (L-7)');
select is((select count(*)::int from public.audit_log where table_name = 'kpi_measurements'), 0, 'measurements are not in the audit log (05_audit)');

select throws_ok($$ select kpi.compute('ZZZ-01') $$, '22023', null, 'compute: a code that is not in the catalogue');
select throws_ok($$ select kpi.compute(null) $$, '22023', null, 'compute: no code');
select throws_ok(format($$ select kpi.compute('OPS-03', %L) $$, work.local_date(now())), '22023', null, 'compute: a day that is not over yet');
select throws_ok($$ select kpi.write_rows('BH-03', 'week', '2025-03-03', '2025-03-09',
    array[row('company', null, 1, 1, 1, '{}', null, null)::kpi.result], false) $$, '22023', null, 'the writer refuses a row that does not say whether its data are complete');
select throws_ok($$ select kpi.write_rows('BH-03', 'week', '2025-03-03', '2025-03-09',
    array[row('role', null, 1, 1, 1, '{}', true, null)::kpi.result], false) $$, '22023', null, 'and an unknown subject');

-- ---- targets (Q-18) --------------------------------------------------------------------------------------
select is((select count(*)::int from public.kpi_definitions where active), 0, 'no KPI is active, and they are measured all the same (Q-18)');
insert into public.kpi_targets (kpi_code, scope_type, scope_id, period_type, target_value, effective_from) values
  ('BH-03', 'company', null, 'week', 80, '2025-01-01'), ('BH-03', 'company', null, 'week', 90, '2025-03-04'),
  ('BH-03', 'company', null, 'week', 99, '2025-03-10'), ('BH-03', 'company', null, 'month', 55, '2025-03-05'),
  ('BH-03', 'role', null, 'week', 70, '2025-01-01');
select lives_ok($$ select kpi.compute('BH-03', '2025-03-05') $$, 'a run with targets set');
select is(pg_temp.row_of('BH-03', '2025-03-03'), '2025-03-09 3/4 75 target 90 complete', 'the latest target in force in the period, for the same cadence');
select is((select m.target_value from public.kpi_measurements m where m.kpi_code = 'BH-03' and m.subject_type = 'person'), 70::numeric, 'a person: the role''s target');
insert into public.kpi_targets (kpi_code, scope_type, scope_id, period_type, target_value, effective_from)
values ('BH-03', 'person', 'a0000000-0000-4000-8000-000000000002', 'week', 60, '2025-01-01');
select lives_ok($$ select kpi.compute('BH-03', '2025-03-05') $$, 'and with one of their own');
select is((select m.target_value from public.kpi_measurements m where m.kpi_code = 'BH-03' and m.subject_type = 'person'), 60::numeric, 'their own target first');

-- ---- finished days only ----------------------------------------------------------------------------------
insert into public.handoffs (id, from_department_id, to_department_id, due_on, created_at)
values (pg_temp.i('yesterday'), pg_temp.dept('social_media'), pg_temp.dept('studio'), work.local_date(now()) - 1, now() - interval '20 days'),
       (pg_temp.i('today'), pg_temp.dept('social_media'), pg_temp.dept('studio'), work.local_date(now()), now() - interval '20 days');
select lives_ok($$ select kpi.compute('BH-03') $$, 'the period that holds yesterday');
select is((select array[pg_temp.i('yesterday') = any (m.source_record_ids), pg_temp.i('today') = any (m.source_record_ids)]
           from public.kpi_measurements m where m.kpi_code = 'BH-03' and m.subject_type = 'company' and work.local_date(now()) - 1 between m.period_start and m.period_end),
  array[true, false], 'what was due yesterday counts; what is due today is not late yet');

-- ---- snapshots -------------------------------------------------------------------------------------------
select lives_ok($$ select kpi.compute('FND-03', '2025-03-05') $$, 'a snapshot KPI, asked for a period long past');
select is(pg_temp.row_of('FND-03', '2025-03-03'), '2025-03-09 -/- - target - incomplete', 'says that it is not known: the panel keeps no history of health');
update public.kpi_measurements set numerator = 5, denominator = 6, actual_value = 5, data_complete = true where kpi_code = 'FND-03' and period_start = '2025-03-03';
select lives_ok($$ select kpi.compute('FND-03', '2025-03-05') $$, 'asked again');
select is(pg_temp.row_of('FND-03', '2025-03-03'), '2025-03-09 5/6 5 target - complete', 'a number recorded then is never replaced by today''s');

-- ---- compute_all -----------------------------------------------------------------------------------------
create temp table t0 on commit drop as select clock_timestamp() as at;
create temp table run1 on commit drop as select kpi.compute_all() as r;
select ok((select clock_timestamp() - t0.at < interval '30 seconds' from t0), 'compute_all on the seed takes under 30 seconds (docs/07: under 10 minutes)');
select diag('compute_all on the seed: ' || (select round(extract(epoch from clock_timestamp() - t0.at)::numeric * 1000) from t0) || ' ms, ' || (select r::text from run1));
select is((select r -> 'failures' from run1), '[]'::jsonb, 'compute_all: no KPI fails on the seed');
select ok((select (r ->> 'kpis')::int >= 26 from run1), 'compute_all: every registered KPI');
select is_empty($$ select r.code from kpi.registry_management() r
                   where not exists (select 1 from public.kpi_measurements m where m.kpi_code = r.code
                                     and work.local_date(now()) - 1 between m.period_start and m.period_end) $$,
  'compute_all: each of the 26 has a row for the period that holds yesterday');
select is((select array[count(*) filter (where d.cadence = 'day' and m.period_start = work.local_date(now()) - 2) > 0,
                        count(*) filter (where r.snapshot and m.period_end < work.local_date(now()) - 1 and m.period_start > '2025-06-30' and m.computed_at = now()) > 0]
           from public.kpi_measurements m join kpi.registry_management() r on r.code = m.kpi_code join public.kpi_definitions d on d.code = r.code),
  array[true, false], 'compute_all: also the period before, for late entries; never of a snapshot');
select is((select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()), 1, 'compute_all takes the same lock, so the two wait for each other (L-7)');
create temp table all1 on commit drop as select pg_temp.fingerprint() as f;
select is((select kpi.compute_all() -> 'failures'), '[]'::jsonb, 'compute_all again');
select is(pg_temp.fingerprint(), (select a.f from all1 a), 'leaves the same rows and numbers');
select is((select count(*)::int from public.kpi_measurements where actual_value is null and data_complete and denominator is distinct from 0), 0,
  'a complete row without a value is always 0 of 0: nothing was due');

-- ---- a KPI that fails ------------------------------------------------------------------------------------
create or replace function kpi.bh_03(p_from date, p_to date) returns setof kpi.result
  language plpgsql stable set search_path = public, pg_temp as $$ begin raise exception 'broken on purpose' using errcode = 'XT009'; end $$;
create function kpi.registry_zz_test() returns table (code text, snapshot boolean, records text[], measures text)
  language sql immutable as $$ values ('ZZZ-01', false, '{task}'::text[], 'Not in the catalogue') $$;
create temp table others on commit drop as select count(*)::int as n from public.kpi_measurements where kpi_code <> 'BH-03';
update public.kpi_measurements set actual_value = -1 where kpi_code = 'OPS-04';
create temp table run2 on commit drop as select kpi.compute_all() as r;
select is((select string_agg((x ->> 'code') || ' ' || (x ->> 'sqlstate'), ', ' order by x ->> 'code') from run2, jsonb_array_elements(r -> 'failures') x),
  'BH-03 XT009, BH-03 XT009, ZZZ-01 22023', 'a KPI that fails, in both periods, and one that is not in the catalogue are named');
select is((select count(*)::int from public.kpi_measurements where kpi_code = 'OPS-04' and actual_value = -1), 0, 'the KPIs after it are still worked out');
select is((select count(*)::int from public.kpi_measurements where kpi_code <> 'BH-03'), (select n from others), 'and no row is lost');
select is((select bool_or(m.data_complete) from public.kpi_measurements m where m.kpi_code = 'BH-03' and m.period_start > '2025-06-30'), false,
  'the rows of the KPI that failed are marked incomplete: they are stale');
-- What the page can show (L-4). OPS-06 has never run in the month of May 2025: rows are made for its people.
select is((select bool_and(m.breakdown @> '[{"by": "status", "key": "not_calculated"}]') from public.kpi_measurements m where m.kpi_code = 'BH-03' and m.period_start > '2025-06-30'), true,
  'and say "not calculated"');
create or replace function kpi.ops_06(p_from date, p_to date) returns setof kpi.result
  language plpgsql stable set search_path = public, pg_temp as $$ begin raise exception 'broken' using errcode = 'XT009'; end $$;
create temp table run3 on commit drop as select kpi.compute_all('2025-05-15') as r;
select results_eq($$ select m.subject_type, m.subject_id, m.actual_value, m.data_complete, m.breakdown from public.kpi_measurements m
                     where m.kpi_code = 'OPS-06' and m.period_start = '2025-05-01' order by 1 $$,
  $$ values ('company', null::uuid, null::numeric, false, '[{"by": "status", "key": "not_calculated", "num": 1}]'::jsonb),
            ('person', 'a0000000-0000-4000-8000-000000000004'::uuid, null, false, '[{"by": "status", "key": "not_calculated", "num": 1}]') $$,
  'L-4: a KPI that fails on the first night of a period leaves rows that say so');
create temp table run4 on commit drop as select kpi.compute_all('2025-05-15') as r;
select is((select jsonb_array_length(m.breakdown) from public.kpi_measurements m where m.kpi_code = 'OPS-06' and m.period_start = '2025-05-01' and m.subject_type = 'company'), 1, 'said once, however many nights it fails');
create or replace function kpi.ops_06(p_from date, p_to date) returns setof kpi.result
  language sql stable set search_path = public, pg_temp as $$
  select r.* from kpi.rollup(null, 'pct', true, kpi.operations_rows(p_from, p_to)) r $$;
do $$ begin perform kpi.compute('OPS-06', '2025-05-15'); end $$;
select is((select count(*)::int from public.kpi_measurements m where m.kpi_code = 'OPS-06' and m.period_start = '2025-05-01' and m.breakdown is not null), 0, 'the next good run writes over it');
select is((select jsonb_array_length(failures) || ' ' || (finished_at is not null)::text || ' ' || (failures -> 0 ->> 'message') from kpi.runs order by id desc offset 2 limit 1),
  '3 true broken on purpose', 'kpi.runs keeps the errors of the run');

-- ---- the nightly job -------------------------------------------------------------------------------------
select throws_ok($$ select private.schedule_kpi_job() $$, '55000', null, 'the job is refused outside staging and production');
select is(private.schedule_kpi_job(true), 0, 'and a migration there schedules nothing');
select set_config('app.environment', 'staging', true);
select is(array[private.schedule_kpi_job(), private.schedule_kpi_job()], array[1, 1], 'staging: scheduled, and safe to repeat');
select results_eq($$ select jobname::text, schedule::text, command::text, username::text from cron.job where jobname = 'kiganto-kpi-compute' $$,
  $$ values ('kiganto-kpi-compute', '30 19 * * *', 'set client_min_messages = error; set statement_timeout = ''15min''; select kpi.compute_all()', 'postgres') $$, 'one job: 19:30 UTC, 01:00 IST');

select * from finish();
rollback;

-- P1-T04p: access-check timing bounds (BUILD_PLAN P1-T04p), on demand and before releases:
--   bash scripts/perf.sh
-- Not part of `supabase test db`: wall-clock times depend on the machine. The deterministic checks
-- (policy shape, the same rows as the row helpers, current_person_id() calls per statement, no timing
-- oracle) are in supabase/tests/rls/90_perf.test.sql.
--
-- As each of the 14 seeded users (RLS applies; median of 5 runs after one warm-up run):
--   seed:  every search under 100 ms, the 50-row tasks list under 100 ms;
--   large: 4,000 brands hidden from the Account Manager (their AM is a second, fictional AM) and 1,000 tasks on
--          them (Founder to Founder, social media): every search under 1 s, the list under 500 ms.
-- Searches: search_records('zzh hidden', 10) (matches only the large fixture), ('qqnomatchqq', 10),
-- ('te', 5). The list: tasks with brand and assignee names, order by due date, limit 50, counted as
-- count(x) so that Postgres keeps both joins (with count(*) it drops them and the brands policy never
-- runs).
--
-- Fixtures are fictional and inserted as postgres in one transaction, which is rolled back. Ends with
-- an error (psql exit code 3) if any timing is over its bound.
\set ON_ERROR_STOP 1
begin;
set local statement_timeout = 0;

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create temp table perf_users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into perf_users values
  (1, 'founder', 'a0000000-0000-4000-8000-000000000001'), (2, 'bh', 'a0000000-0000-4000-8000-000000000002'),
  (3, 'dmh', 'a0000000-0000-4000-8000-000000000003'), (4, 'oh', 'a0000000-0000-4000-8000-000000000004'),
  (5, 'hos', 'a0000000-0000-4000-8000-000000000005'), (6, 'exec', 'a0000000-0000-4000-8000-000000000006'),
  (7, 'ops', 'a0000000-0000-4000-8000-000000000007'), (8, 'am', 'a0000000-0000-4000-8000-000000000008'),
  (9, 'tl', 'a0000000-0000-4000-8000-000000000009'), (10, 'emp', 'a0000000-0000-4000-8000-000000000010'),
  (11, 'hr', 'a0000000-0000-4000-8000-000000000011'), (12, 'talent', 'a0000000-0000-4000-8000-000000000012'),
  (13, 'fin', 'a0000000-0000-4000-8000-000000000013'), (14, 'admin', 'a0000000-0000-4000-8000-000000000014');
create temp table perf_results (phase text, n int, who text, what text, ms numeric, bound numeric) on commit drop;

-- ms(person, sql, runs): median milliseconds of the runs, as that person; one warm-up run first.
create function pg_temp.ms(p uuid, q text, runs int) returns numeric language plpgsql as $$
declare t0 timestamptz; i int; c bigint; times numeric[] := '{}';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  for i in 0..runs loop
    t0 := clock_timestamp();
    execute q into c;
    if i > 0 then times := times || (extract(epoch from clock_timestamp() - t0) * 1000)::numeric; end if;
  end loop;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return round((select percentile_cont(0.5) within group (order by x) from unnest(times) x)::numeric, 1);
end $$;

-- measure(phase, search bound, list bound): every user, every statement.
create function pg_temp.measure(p_phase text, p_search numeric, p_list numeric) returns void language plpgsql as $$
begin
  insert into perf_results
  select p_phase, u.n, u.who, x.what, pg_temp.ms(u.id, x.q, 5), case when x.what = 'list' then p_list else p_search end
  from perf_users u cross join (values
    ('search zzh hidden', 'select count(*) from public.search_records(''zzh hidden'', 10)'),
    ('search qqnomatchqq', 'select count(*) from public.search_records(''qqnomatchqq'', 10)'),
    ('search te', 'select count(*) from public.search_records(''te'', 5)'),
    ('list', $q$ select count(x) from (
                   select t.id, t.key, t.title, t.status, t.due_at, b.name, a.full_name
                   from public.tasks t
                   left join public.brands b on b.id = t.brand_id
                   left join public.people a on a.id = t.assignee_id
                   order by t.due_at, t.id limit 50) x $q$)) x (what, q)
  order by u.n;
end $$;

-- Statistics as in production (right after a reset the seed has none, and plans differ). Only the three
-- tables the plans depend on (P1-T04q; P1-T04p security I-3): the statistics ANALYZE writes are not rolled
-- back, so the file touches no other table's.
set local client_min_messages = error;
analyze public.brands, public.tasks, public.people;
set local client_min_messages = notice;
do $$ begin perform pg_temp.measure('seed', 100, 100); end $$;

-- Their AM is a second, fictional Account Manager (P1-T04b's column guard lets account_manager_id name
-- only an Account Manager), so the seeded AM does not see them.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status)
select 'f9200000-0000-4000-8000-0000000000a2', 'perf.am2@kigantoglobal.test', 'Perf Second AM', 'account_manager',
       d.unit_id, d.id, 'a0000000-0000-4000-8000-000000000005', 'active'
from public.departments d where d.code = 'account_management';
insert into public.brands (id, slug, name, kind, status, account_manager_id)
select md5('perf-brand-' || g)::uuid, 'zzh-' || g, 'ZZH hidden ' || g, 'client', 'active', 'f9200000-0000-4000-8000-0000000000a2'
from generate_series(1, 4000) g;
insert into public.tasks (id, key, title, brand_id, unit_id, department_id, assigned_by, assignee_id, due_at)
select md5('perf-task-' || g)::uuid, 'ZZT-' || g, 'ZZH hidden task zzh-' || g, md5('perf-brand-' || g)::uuid, d.unit_id, d.id,
       'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', now() + interval '7 days'
from generate_series(1, 1000) g cross join (select id, unit_id from public.departments where code = 'social_media') d;
analyze public.brands; analyze public.tasks;
select 'brands ' || (select count(*) from public.brands) || ' (hidden ' || (select count(*) from public.brands where slug like 'zzh-%')
       || '), tasks ' || (select count(*) from public.tasks) || ' (hidden ' || (select count(*) from public.tasks where key like 'ZZT-%')
       || ')' as large_fixture;
do $$ begin perform pg_temp.measure('large', 1000, 500); end $$;

\echo
\echo == Median ms per user (seed | large fixture)
select r.who,
       max(r.ms) filter (where phase = 'seed' and what = 'search zzh hidden') as "seed zzh",
       max(r.ms) filter (where phase = 'seed' and what = 'search qqnomatchqq') as "seed none",
       max(r.ms) filter (where phase = 'seed' and what = 'search te') as "seed te",
       max(r.ms) filter (where phase = 'seed' and what = 'list') as "seed list",
       max(r.ms) filter (where phase = 'large' and what = 'search zzh hidden') as "large zzh",
       max(r.ms) filter (where phase = 'large' and what = 'search qqnomatchqq') as "large none",
       max(r.ms) filter (where phase = 'large' and what = 'search te') as "large te",
       max(r.ms) filter (where phase = 'large' and what = 'list') as "large list"
from perf_results r group by r.n, r.who order by r.n;

\echo == Bounds
select phase, what, bound as bound_ms, max(ms) as worst_ms,
       (array_agg(who order by ms desc))[1] as worst_user,
       case when max(ms) < bound then 'ok' else 'OVER' end as result
from perf_results group by phase, what, bound
order by phase desc, what;

do $$
declare over int; total int;
begin
  select count(*) filter (where ms >= bound), count(*) into over, total from perf_results;
  if over > 0 then
    raise exception 'PERF FAIL: % of % timings over their bound', over, total;
  end if;
  raise notice 'PERF PASS: all % timings within their bounds (rolled back, nothing kept)', total;
end $$;
rollback;

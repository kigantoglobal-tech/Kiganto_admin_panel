-- P1-T07 (P1-T04p QA and security note): access-check timing as delegations and grants grow.
--   bash scripts/perf.sh supabase/perf/92_reach_growth.sql
-- Not part of `supabase test db`: wall-clock times depend on the machine.
--
-- The reach sets (private.department_ids / unit_ids, and through them can_see_*) read every live
-- delegation and grant of the signed-in person on each statement. P1-T04p security measured 50 to
-- 100 ms per hidden-row lookup and 85 to 165 ms per search with 60 delegations and 107 grants, a
-- dimension 90_perf_timing.sql (seed, and 4,000 hidden brands) does not cover. This file builds that
-- shape on top of the seed and the 4,000 hidden brands, then times, as each of the 14 seeded users
-- (median of 5 runs after one warm-up run):
--   lookup: one hidden brand by id (the row exists; RLS hides it from all but the top roles) under 250 ms;
--   tasks:  one hidden task by id under 250 ms;
--   search: search_records('zzh hidden', 10) under 500 ms;
--   list:   the 50-row tasks list with brand and assignee names under 500 ms.
-- The bounds are about 2.5 times the security review's worst figures on a busy machine, so a change that
-- makes the reach sets grow per row (not per statement) fails here.
--
-- Fixture (fictional, inserted as postgres, rolled back):
--   40 extra people (ids 7e..), random roles from a fixed seed, managers among themselves and the seed,
--     some exited or with exit_on passed; random department leads among them;
--   60 delegations around today (covers approvals, remarks or alerts; some ended, some not started),
--     30 of them to seeded people;
--   107 grants: 80 live (unit, department, brand) and 27 expired or pointing at nothing, 60 of them to
--     seeded people;
--   4,000 brands hidden from everyone but the top roles (their AM is an extra Account Manager) and
--   1,000 tasks on them (as 90_perf_timing).
-- Ends with an error (psql exit code 3) if any timing is over its bound.
\set ON_ERROR_STOP 1
begin;
set local statement_timeout = 0;
select setseed(0.0707);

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
create temp table perf_results (n int, who text, what text, ms numeric, bound numeric) on commit drop;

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

-- ---- fixture ------------------------------------------------------------------------------------------
create temp table d0 on commit drop as select (now() at time zone 'Asia/Kolkata')::date as d;

insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id,
                           employment_status, exit_on)
select ('7e000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid,
       'perf.p' || g || '@kigantoglobal.test', 'Perf Person ' || g,
       (array['employee', 'team_lead', 'employee', 'sales_exec', 'account_manager', 'employee', 'talent',
              'digital_marketing_head', 'operations_head', 'employee'])[1 + (g % 10)]::public.app_role,
       d.unit_id, d.id,
       case when g <= 14 then ('a0000000-0000-4000-8000-0000000000' || lpad((1 + (g % 14))::text, 2, '0'))::uuid
            else ('7e000000-0000-4000-8000-' || lpad((g - 14)::text, 12, '0'))::uuid end,
       case when g % 13 = 0 then 'exited' else 'active' end::public.employment_status,
       case when g % 11 = 0 then (select d from d0) - 1 end
from generate_series(1, 40) g
cross join lateral (select x.id, x.unit_id from public.departments x order by x.code offset (g % 14) limit 1) d;
-- random department leads among the extra people (the Team Leads), unit heads unchanged
update public.departments x set lead_person_id = p.id
from (select p.id, row_number() over (order by p.id) as r from public.people p
      where p.id::text like '7e000000-%' and p.role = 'team_lead') p
where x.code in ('seo', 'influencer', 'studio', 'tech') and p.r = 1 + (ascii(x.code) % 4);

-- 60 delegations around today: 30 to seeded people, 30 among the extra people
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
select f.id, t.id, (select d from d0) + (g % 5) - 3, (select d from d0) + (g % 7) - 2,
       (array['{approvals}', '{remarks}', '{alerts}', '{approvals,remarks}'])[1 + (g % 4)]::text[]
from generate_series(1, 60) g
cross join lateral (select id from public.people where id::text like '7e000000-%' order by id offset (g % 40) limit 1) f
cross join lateral (select id from public.people
                    where case when g <= 30 then id::text like 'a0000000-%' else id::text like '7e000000-%' end
                      and id <> f.id
                    order by id offset (g % 13) limit 1) t;

-- 107 grants: 80 live (unit, department, brand), 27 expired or dangling; 60 to seeded people
insert into public.access_grants (person_id, scope_type, scope_id, reason, expires_at, granted_by)
select p.id, s.scope_type, s.scope_id, 'perf (P1-T07)',
       case when g > 80 and g % 2 = 0 then now() - interval '1 day' end,
       'a0000000-0000-4000-8000-000000000002'
from generate_series(1, 107) g
cross join lateral (select id from public.people
                    where case when g <= 60 then id::text like 'a0000000-%' else id::text like '7e000000-%' end
                    order by id offset (g % 14) limit 1) p
cross join lateral (
  select * from (
    select 'unit'::public.scope_type as scope_type, u.id as scope_id from public.business_units u
    union all select 'department', x.id from public.departments x
    union all select 'brand', b.id from public.brands b) all_scopes
  order by md5(g::text || scope_id::text) limit 1) s0
cross join lateral (  -- every fourth expired-or-dangling grant points at nothing
  select s0.scope_type, case when g > 80 and g % 4 = 1 then md5('perf-dangling-' || g)::uuid else s0.scope_id end as scope_id) s;

-- Their AM is an extra Account Manager (a brand's AM must hold that role, P1-T04b), so the seeded
-- Account Manager does not see them either.
insert into public.brands (id, slug, name, kind, status, account_manager_id)
select md5('perf-brand-' || g)::uuid, 'zzh-' || g, 'ZZH hidden ' || g, 'client', 'active', '7e000000-0000-4000-8000-000000000004'
from generate_series(1, 4000) g;
insert into public.tasks (id, key, title, brand_id, unit_id, department_id, assigned_by, assignee_id, due_at)
select md5('perf-task-' || g)::uuid, 'ZZT-' || g, 'ZZH hidden task zzh-' || g, md5('perf-brand-' || g)::uuid, d.unit_id, d.id,
       'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', now() + interval '7 days'
from generate_series(1, 1000) g cross join (select id, unit_id from public.departments where code = 'social_media') d;

set local client_min_messages = error;
analyze;
set local client_min_messages = notice;
select 'people ' || (select count(*) from public.people) || ', delegations ' || (select count(*) from public.delegations)
       || ', grants ' || (select count(*) from public.access_grants) || ', brands ' || (select count(*) from public.brands)
       || ', tasks ' || (select count(*) from public.tasks) as fixture;

-- ---- timings ----------------------------------------------------------------------------------------------
insert into perf_results
select u.n, u.who, x.what, pg_temp.ms(u.id, x.q, 5), x.bound
from perf_users u cross join (values
  ('lookup', $q$ select count(*) from public.brands where id = md5('perf-brand-1234')::uuid $q$, 250::numeric),
  ('tasks', $q$ select count(*) from public.tasks where id = md5('perf-task-321')::uuid $q$, 250),
  ('search', $q$ select count(*) from public.search_records('zzh hidden', 10) $q$, 500),
  ('list', $q$ select count(x) from (
                select t.id, t.key, t.title, t.status, t.due_at, b.name, a.full_name
                from public.tasks t
                left join public.brands b on b.id = t.brand_id
                left join public.people a on a.id = t.assignee_id
                order by t.due_at, t.id limit 50) x $q$, 500)) x (what, q, bound)
order by u.n;

\echo
\echo == Median ms per user (60 delegations, 107 grants, 4,000 hidden brands)
select r.who,
       max(r.ms) filter (where what = 'lookup') as "brand lookup",
       max(r.ms) filter (where what = 'tasks') as "task lookup",
       max(r.ms) filter (where what = 'search') as "search",
       max(r.ms) filter (where what = 'list') as "list"
from perf_results r group by r.n, r.who order by r.n;

\echo == Bounds
select what, bound as bound_ms, max(ms) as worst_ms, (array_agg(who order by ms desc))[1] as worst_user,
       case when max(ms) < bound then 'ok' else 'OVER' end as result
from perf_results group by what, bound order by what;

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

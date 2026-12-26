-- P1-T09: thread_badges_for timing bound (BUILD_PLAN P1-T09: "badge RPC returns counts for 50 keys in
-- under 50 ms on the seed"), on demand and before releases, the same way as P1-T04p's perf files:
--   bash scripts/perf.sh supabase/perf/91_thread_badges.sql        (once P1-T04p is merged), or
--   docker exec -i supabase_db_kiganto-os psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 < supabase/perf/91_thread_badges.sql
-- Not part of `supabase test db`: wall-clock times depend on the machine (the bound failed under load in
-- P1-T09 round 1, QA I-1). The counts are checked in supabase/tests/threads/07_badges.test.sql.
--
-- As each of the 14 seeded users (RLS applies; median of 5 runs after one warm-up run):
--   seed:  the six remarks of 07_badges (on KG-1001, Demo Foods, the people page and a KPI tile) and the
--          50 keys of a busy page (the 40 seeded tasks, the 6 brands, 4 opportunities): under 50 ms.
--   worst: two remarks on every seeded task (86 remarks), the same 50 keys: under 50 ms (P1-T04q).
--   tasks: 50 task keys (the 40 seeded tasks and 10 more), every one with remarks: under 50 ms
--          (BUILD_PLAN P1-T04q: "thread badges for 50 task keys with remarks on every key under 50 ms
--          for every seeded user").
-- Fixtures are fictional and inserted in one transaction, which is rolled back. Ends with an error
-- (psql exit code 3) if a timing is over its bound.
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
create temp table perf_results (phase text, n int, who text, ms numeric, bound numeric) on commit drop;

-- act(person, sql): run as that person; stops the file on an error.
create function pg_temp.act(p uuid, q text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute q;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;
-- A remark and its first message, written by that person through the API.
create function pg_temp.raise(p uuid, rt text, rid uuid, page text, typ text, anchor text default null) returns void
language sql as $$
  select pg_temp.act(p, format($q$ select public.start_thread(%L, %L, %L, %L, %L, 'First message') $q$, rt, rid, page, anchor, typ));
$$;
-- badge_ms(person, keys): median milliseconds of 5 runs of thread_badges_for, after one warm-up run.
create function pg_temp.badge_ms(p uuid, keys jsonb) returns numeric language plpgsql as $$
declare
  t0 timestamptz;
  ms numeric[] := '{}';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform count(*) from public.thread_badges_for(keys);
  for i in 1..5 loop
    t0 := clock_timestamp();
    perform count(*) from public.thread_badges_for(keys);
    ms := ms || (extract(epoch from clock_timestamp() - t0) * 1000)::numeric;
  end loop;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return round((select percentile_cont(0.5) within group (order by x) from unnest(ms) x)::numeric, 2);
end $$;

-- The six remarks of 07_badges.
do $$ begin
  perform pg_temp.raise('a0000000-0000-4000-8000-000000000009', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction');
  perform pg_temp.raise('a0000000-0000-4000-8000-000000000008', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'escalation');
  perform pg_temp.raise('a0000000-0000-4000-8000-000000000010', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'note');
  perform pg_temp.raise('a0000000-0000-4000-8000-000000000002', 'page', null, 'people', 'instruction');
  perform pg_temp.raise('a0000000-0000-4000-8000-000000000010', 'brand', 'b0000000-0000-4000-8000-000000000001', 'brand:demo-foods', 'note');
  perform pg_temp.raise('a0000000-0000-4000-8000-000000000009', 'kpi', 'a0000000-0000-4000-8000-000000000010', 'kpis', 'instruction', 'kpi:EMP-01');
end $$;

create temp table perf_keys on commit drop as
select jsonb_agg(x) as keys from (
  select jsonb_build_object('record_type', 'task', 'record_id', t.id) x from public.tasks t
  union all select jsonb_build_object('record_type', 'brand', 'record_id', b.id) from public.brands b
  union all (select jsonb_build_object('record_type', 'opportunity', 'record_id', o.id) from public.opportunities o order by o.code limit 4)) s;
do $$ begin
  if (select jsonb_array_length(keys) from perf_keys) <> 50 then
    raise exception 'expected 50 keys, got %', (select jsonb_array_length(keys) from perf_keys);
  end if;
end $$;

insert into perf_results select 'seed', u.n, u.who, pg_temp.badge_ms(u.id, (select keys from perf_keys)), 50 from perf_users u;

-- Worst case: two remarks on every seeded task, three messages each (as 07_badges).
insert into public.threads (record_type, record_id, page_key, type)
select 'task', t.id, 'tasks', case when g = 1 then 'instruction' else 'note' end::public.thread_type
from public.tasks t cross join generate_series(1, 2) g;
insert into public.thread_participants (thread_id, person_id, role)
select th.id, 'a0000000-0000-4000-8000-000000000009', 'raiser' from public.threads th
where not exists (select 1 from public.thread_messages m where m.thread_id = th.id) on conflict do nothing;
insert into public.thread_messages (thread_id, author_id, body)
select th.id, case when g = 2 and th.assignee_id is not null then th.assignee_id else 'a0000000-0000-4000-8000-000000000009' end,
       'Message ' || g
from public.threads th cross join generate_series(1, 3) g
where not exists (select 1 from public.thread_messages m where m.thread_id = th.id);
insert into perf_results select 'worst case (86 remarks)', u.n, u.who, pg_temp.badge_ms(u.id, (select keys from perf_keys)), 50 from perf_users u;

-- 50 task keys, every one with remarks (P1-T04q): 10 more tasks (TL to Employee, social media), a note on
-- each with a message from the TL.
insert into public.tasks (id, key, title, unit_id, department_id, assigned_by, assignee_id, due_at)
select md5('perf-badge-task-' || g)::uuid, 'ZZB-' || g, 'Badge task ' || g, d.unit_id, d.id,
       'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', now() + interval '3 days'
from generate_series(1, 10) g cross join (select id, unit_id from public.departments where code = 'social_media') d;
insert into public.threads (record_type, record_id, page_key, type)
select 'task', t.id, 'tasks', 'note' from public.tasks t where t.key like 'ZZB-%';
insert into public.thread_participants (thread_id, person_id, role)
select th.id, 'a0000000-0000-4000-8000-000000000009', 'raiser' from public.threads th
where not exists (select 1 from public.thread_messages m where m.thread_id = th.id) on conflict do nothing;
insert into public.thread_messages (thread_id, author_id, body)
select th.id, 'a0000000-0000-4000-8000-000000000009', 'Message 1' from public.threads th
where not exists (select 1 from public.thread_messages m where m.thread_id = th.id);
create temp table perf_task_keys on commit drop as
select jsonb_agg(jsonb_build_object('record_type', 'task', 'record_id', t.id) order by t.key) as keys from public.tasks t;
do $$ begin
  if (select jsonb_array_length(keys) from perf_task_keys) <> 50
     or exists (select 1 from public.tasks t where not exists (select 1 from public.threads th where th.record_id = t.id)) then
    raise exception 'expected 50 task keys, each with a remark';
  end if;
end $$;
insert into perf_results select '50 task keys, remarks on every key', u.n, u.who, pg_temp.badge_ms(u.id, (select keys from perf_task_keys)), 50
from perf_users u;

\pset pager off
select phase, string_agg(who || ' ' || ms, ', ' order by n) as "median ms per user", max(ms) as max_ms, max(bound) as bound_ms
from perf_results group by phase order by min(case when bound is null then 1 else 0 end);

do $$
declare
  v text;
begin
  select string_agg(phase || ' ' || who || ' ' || ms || ' ms (bound ' || bound || ')', '; ') into v
  from perf_results where bound is not null and ms >= bound;
  if v is not null then
    raise exception 'thread_badges_for over its bound: %', v;
  end if;
  raise notice 'thread_badges_for: every timing under its bound';
end $$;
rollback;

-- P1-T09: thread_badges_for (docs/03 §2 ThreadBadge): counts per record key, and 50 keys in under 50 ms.
-- Remarks:
--   T1 instruction on KG-1001 by the TL (owner the Employee), M1 by the TL
--   T2 escalation on KG-1001 by the AM (owner the Employee, the TL pulled in as watcher), M2 by the AM
--   T3 note on KG-1001 by the Employee, M3 by the Employee
--   T4 instruction on the page people by the BH (owner HR), M4 by the BH
--   T5 note on brand b1 by the Employee, M5 by the Employee
--   T6 instruction on the Employee's KPI scorecard, anchor kpi:EMP-01, by the TL (owner the Employee), M6
begin;
select plan(14);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.act(p uuid, q text) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- A remark (and its first message) by that person.
create function pg_temp.raise(p uuid, n int, rt text, rid text, page text, typ text, anchor text default null) returns text language sql as $$
  select pg_temp.act(p, format($q$ insert into public.threads (id, record_type, record_id, page_key, type, anchor)
           values ('09000000-0000-4000-8000-%s', %L, %L, %L, %L, %L) $q$, lpad(n::text, 12, '0'), rt, rid, page, typ, anchor))
      || ' ' ||
         pg_temp.act(p, format($q$ insert into public.thread_messages (thread_id, author_id, body)
           values ('09000000-0000-4000-8000-%s', public.current_person_id(), 'First message') $q$, lpad(n::text, 12, '0')));
$$;
-- Badges as that person, one line per key: type:anchor open unread overdue escalation.
create function pg_temp.badges(p uuid, keys text) returns text language sql as $$
  select pg_temp.val(p, format($q$ select string_agg(b.record_type || ':' || coalesce(b.anchor, '-') || ' ' || b.open_count || ' '
           || b.unread_for_me || ' ' || b.overdue || ' ' || b.escalation, ' | '
           order by b.record_type, b.record_id, b.page_key, b.anchor nulls first)
         from public.thread_badges_for(%L::jsonb) b $q$, keys));
$$;

select is(array[
  pg_temp.raise('a0000000-0000-4000-8000-000000000009', 1, 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction'),
  pg_temp.raise('a0000000-0000-4000-8000-000000000008', 2, 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'escalation'),
  pg_temp.raise('a0000000-0000-4000-8000-000000000010', 3, 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'note'),
  pg_temp.raise('a0000000-0000-4000-8000-000000000002', 4, 'page', null, 'people', 'instruction'),
  pg_temp.raise('a0000000-0000-4000-8000-000000000010', 5, 'brand', 'b0000000-0000-4000-8000-000000000001', 'brand:demo-foods', 'note'),
  pg_temp.raise('a0000000-0000-4000-8000-000000000009', 6, 'kpi', 'a0000000-0000-4000-8000-000000000010', 'kpis', 'instruction', 'kpi:EMP-01')],
  array['ok ok', 'ok ok', 'ok ok', 'ok ok', 'ok ok', 'ok ok'], 'fixtures: six remarks written through the API');

-- ---- counts -----------------------------------------------------------------------------------------
create temp table k (keys text) on commit drop;
insert into k values ($$[
  {"record_type": "task", "record_id": "d0000000-0000-4000-8000-000000000001"},
  {"record_type": "task", "record_id": "d0000000-0000-4000-8000-000000000002"},
  {"record_type": "page", "page_key": "people"},
  {"record_type": "brand", "record_id": "b0000000-0000-4000-8000-000000000001"},
  {"record_type": "kpi", "record_id": "a0000000-0000-4000-8000-000000000010", "anchor": "kpi:EMP-01"},
  {"record_type": "kpi", "record_id": "a0000000-0000-4000-8000-000000000010", "anchor": "kpi:EMP-02"},
  {"record_type": "kpi", "record_id": "a0000000-0000-4000-8000-000000000010"},
  {"record_type": "task", "record_id": "d0000000-0000-4000-8000-000000000001"}]$$);
select is(pg_temp.badges('a0000000-0000-4000-8000-000000000009', (select keys from k)),
  'brand:- 1 0 false false | kpi:- 1 0 false false | kpi:kpi:EMP-01 1 0 false false | kpi:kpi:EMP-02 0 0 false false | page:- 0 0 false false | task:- 3 1 false true | task:- 0 0 false false',
  'the TL: one row per distinct key; task 1 has 3 open (1 unread: the AM''s escalation he watches; the note is not his) and an escalation; the people page is closed to him');
select is(pg_temp.badges('a0000000-0000-4000-8000-000000000010', (select keys from k)),
  'brand:- 1 0 false false | kpi:- 1 1 false false | kpi:kpi:EMP-01 1 1 false false | kpi:kpi:EMP-02 0 0 false false | page:- 0 0 false false | task:- 3 2 false true | task:- 0 0 false false',
  'the Employee (owner of T1, T2 and T6): two unread on task 1, one on the KPI tile');
select is(pg_temp.badges('a0000000-0000-4000-8000-000000000011', (select keys from k)),
  'brand:- 0 0 false false | kpi:- 1 0 false false | kpi:kpi:EMP-01 1 0 false false | kpi:kpi:EMP-02 0 0 false false | page:- 1 1 false false | task:- 0 0 false false | task:- 0 0 false false',
  'HR: nothing on the task or brand (cannot read them), the KPI tile (scorecards), the people page with one unread');
select is(array[pg_temp.val('a0000000-0000-4000-8000-000000000010', $q$ select public.mark_threads_read('{09000000-0000-4000-8000-000000000001}') $q$),
                pg_temp.badges('a0000000-0000-4000-8000-000000000010',
                  '[{"record_type": "task", "record_id": "d0000000-0000-4000-8000-000000000001"}]'),
                pg_temp.val('a0000000-0000-4000-8000-000000000010', $q$ select count(*) from public.notifications
                  where thread_id = '09000000-0000-4000-8000-000000000001' and read_at is null $q$)],
  array['1', 'task:- 3 1 false true', '0'], 'opening a chat marks it read: one unread left on task 1, its notification read');
select is(array[pg_temp.val('a0000000-0000-4000-8000-000000000009', $q$ select count(*) from public.thread_badges_for('{"record_type": "task"}') $q$),
                pg_temp.val('a0000000-0000-4000-8000-000000000009', $q$ select count(*) from public.thread_badges_for(
                  (select jsonb_agg(jsonb_build_object('record_type', 'task', 'record_id', 'd0000000-0000-4000-8000-000000000001'))
                   from generate_series(1, 501))) $q$)],
  array['0', '22023'], 'not an array: no rows; more than 500 keys: refused');
select is((select count(*)::int from public.thread_badges_for('[{"record_type": "task", "record_id": "d0000000-0000-4000-8000-000000000001"}]')),
  0, 'signed out: no rows');

-- ---- 50 keys in under 50 ms (BUILD_PLAN P1-T09) -----------------------------------------------------
-- The keys of a busy page: the 40 seeded tasks, the 6 brands and 4 opportunities.
insert into k values ((
  select jsonb_agg(x)::text from (
    select jsonb_build_object('record_type', 'task', 'record_id', t.id) x from public.tasks t
    union all select jsonb_build_object('record_type', 'brand', 'record_id', b.id) from public.brands b
    union all (select jsonb_build_object('record_type', 'opportunity', 'record_id', o.id) from public.opportunities o order by o.code limit 4)) s));
select is((select jsonb_array_length(keys::jsonb) from k where keys like '%opportunity%'), 50, 'timing: 50 keys');

create function pg_temp.badge_ms(p uuid, keys jsonb) returns numeric language plpgsql as $$
declare
  t0 timestamptz;
  ms numeric[] := '{}';
  i int;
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
create temp table timing (run text, who text, ms numeric) on commit drop;
create function pg_temp.measure(run text) returns void language sql as $$
  insert into pg_temp.timing
  select run, u.who, pg_temp.badge_ms(u.id, (select keys::jsonb from pg_temp.k where keys like '%opportunity%'))
  from (values ('founder', 'a0000000-0000-4000-8000-000000000001'::uuid), ('tl', 'a0000000-0000-4000-8000-000000000009'),
               ('emp', 'a0000000-0000-4000-8000-000000000010'), ('hos', 'a0000000-0000-4000-8000-000000000005')) u(who, id);
$$;

-- On the seed: the six remarks above (on KG-1001 and Demo Foods); the other 48 keys have none.
select pg_temp.measure('seed');
select diag('thread_badges_for, 50 keys on the seed, median of 5 runs (ms): '
            || (select string_agg(who || ' ' || ms, ', ' order by who) from timing where run = 'seed'));
select cmp_ok((select max(ms) from timing where run = 'seed'), '<', 50::numeric,
  'thread_badges_for: 50 keys in under 50 ms on the seed (founder, TL, Employee, Head of Sales; median of 5)');

-- Worst case, measured and reported (not the plan's target): two remarks on every seeded task, so each
-- of the 40 task keys needs its visibility check (the P1-T04 helpers, about one per key).
insert into public.threads (record_type, record_id, page_key, type)
select 'task', t.id, 'tasks', case when g = 1 then 'instruction' else 'note' end::public.thread_type
from public.tasks t cross join generate_series(1, 2) g;
insert into public.thread_participants (thread_id, person_id, role)
select th.id, 'a0000000-0000-4000-8000-000000000009', 'raiser' from public.threads th
where th.id::text not like '09000000-%' on conflict do nothing;
insert into public.thread_messages (thread_id, author_id, body)
select th.id, case when g = 2 and th.assignee_id is not null then th.assignee_id else 'a0000000-0000-4000-8000-000000000009' end,
       'Message ' || g
from public.threads th cross join generate_series(1, 3) g where th.id::text not like '09000000-%';
select results_eq(
  $$ select count(*)::int, (select count(*)::int from public.thread_messages) from public.threads $$,
  $$ values (86, 246) $$, 'worst case fixtures: 86 remarks, 246 messages');
select pg_temp.measure('all keys with remarks');
select diag('thread_badges_for, 50 keys, every task with remarks, median of 5 runs (ms): '
            || (select string_agg(who || ' ' || ms, ', ' order by who) from timing where run = 'all keys with remarks'));

select is(pg_temp.val('a0000000-0000-4000-8000-000000000001', format($q$ select sum(b.open_count) from public.thread_badges_for(%L::jsonb) b $q$,
                      (select keys from k where keys like '%opportunity%'))),
  '84', 'the Founder: all 84 open remarks on those keys (80 worst-case remarks, T1 T2 T3 and T5)');
select is(pg_temp.val('a0000000-0000-4000-8000-000000000010', format($q$ select sum(b.open_count) from public.thread_badges_for(%L::jsonb) b $q$,
                      (select keys from k where keys like '%opportunity%'))),
  '34', 'the Employee: 2 on each of the 15 tasks they read, T1 T2 T3 on KG-1001 and T5 on b1');
select is(pg_temp.val('a0000000-0000-4000-8000-000000000009', format($q$ select sum(b.open_count) from public.thread_badges_for(%L::jsonb) b $q$,
                      (select keys from k where keys like '%opportunity%'))),
  '44', 'the TL: 2 on each of the 20 tasks they read, T1 T2 T3 and T5');
select is(pg_temp.val('a0000000-0000-4000-8000-000000000005', format($q$ select count(*) from public.thread_badges_for(%L::jsonb) b $q$,
                      (select keys from k where keys like '%opportunity%'))),
  '50', 'one row per key, also for keys the asker cannot read (zero counts)');

select * from finish();
rollback;

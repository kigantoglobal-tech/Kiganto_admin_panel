-- P1-T04q: timing bounds for threads.record_readers, audit_log pages and the child tables
-- (BUILD_PLAN P1-T04q), on demand and before releases: bash scripts/perf.sh
-- Not part of `supabase test db`: wall-clock times depend on the machine. The answers are checked in
-- supabase/tests/rls/90_perf.test.sql (record_readers against person_sees person by person, the child
-- policies against the lookup helpers, audit page call counts).
--
--   readers  200 people with a login and access (the 14 seeded and 186 fictional ones):
--            record_readers for a task, a brand, a project, two pages and a person, each under 50 ms
--            (median of 5, as the owner, as the definer callers run it). Opportunity and KPI keep
--            P1-T09's person-by-person check: reported, no bound.
--   audit    about 10,000 audit rows (the fixtures' own), 1,500 of them remark-table rows: the Founder's
--            latest 50 (order by at desc, id desc) and the next page by keyset, and the Portal Admin's
--            latest 50 of its tables, each under 100 ms. Reported, no bound: whole-table counts (every
--            remark row is content-checked; the audit page shows no exact count, decision D-6), and the
--            Portal Admin's latest 50 with no table filter. Since round 2 audit_log_select reads
--            private.reach_audit_tables() (one set per statement) and is shaped so that the planner walks
--            audit_log_at_id_idx; 90_perf section 7 pins the call counts that follow from that plan.
--   children with 4,000 brands and 1,000 tasks hidden from the AM: brand_members, task_events and calls
--            read in full by every seeded user, each under 100 ms.
-- Fixtures are fictional and inserted as postgres in one transaction, which is rolled back. Ends with
-- an error (psql exit code 3) if a timing is over its bound.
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
create temp table perf_results (phase text, n int, who text, what text, ms numeric, bound numeric, info text) on commit drop;

-- ms(person, sql, runs): median milliseconds as that person (RLS applies); one warm-up run first.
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
-- owner_ms(sql, runs): the same as the owner with no claims (record_readers' callers are definer code).
create function pg_temp.owner_ms(q text, runs int) returns numeric language plpgsql as $$
declare t0 timestamptz; i int; c bigint; times numeric[] := '{}';
begin
  for i in 0..runs loop
    t0 := clock_timestamp();
    execute q into c;
    if i > 0 then times := times || (extract(epoch from clock_timestamp() - t0) * 1000)::numeric; end if;
  end loop;
  return round((select percentile_cont(0.5) within group (order by x) from unnest(times) x)::numeric, 1);
end $$;

-- ---- readers: 200 people with access -----------------------------------------------------------------
insert into public.people (id, auth_user_id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status)
select md5('perf-person-' || g)::uuid, md5('perf-person-' || g)::uuid, ('perf.person' || g || '@kigantoglobal.test')::citext,
       'Perf Person ' || g,
       (case when g % 20 = 0 then 'account_manager' when g % 15 = 0 then 'team_lead' when g % 31 = 0 then 'sales_exec'
             else 'employee' end)::public.app_role,
       d.unit_id, d.id,
       case when g % 15 = 0 then 'a0000000-0000-4000-8000-000000000003'::uuid else 'a0000000-0000-4000-8000-000000000009'::uuid end,
       'active'
from generate_series(1, 186) g
cross join lateral (select id, unit_id from public.departments
                    where code in ('social_media', 'performance_ads', 'seo', 'influencer', 'studio', 'tech', 'ai', 'account_management')
                    order by code offset (g % 8) limit 1) d;
insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id)
select 'f9200000-0000-4000-8000-000000000001', 'PERF-P1', 'b0000000-0000-4000-8000-000000000001', d.unit_id, d.id,
       'Perf project', 'campaign', 'a0000000-0000-4000-8000-000000000010'
from public.departments d where d.code = 'social_media';
insert into public.project_members (project_id, person_id)
select 'f9200000-0000-4000-8000-000000000001', md5('perf-person-' || g)::uuid from generate_series(1, 20) g;
set local client_min_messages = error;
analyze public.brands, public.tasks, public.people;
set local client_min_messages = notice;
select count(*) as people_with_access from public.people where auth_user_id is not null and auth_hooks.person_has_access(id);

insert into perf_results (phase, n, who, what, ms, bound, info)
select 'readers (200 people)', 0, 'owner', x.what, pg_temp.owner_ms(x.q, 5), x.bound, null
from (values
  ('task KG-1001', $q$ select cardinality(threads.record_readers('task', 'd0000000-0000-4000-8000-000000000001', null)) $q$, 50::numeric),
  ('brand Demo Foods', $q$ select cardinality(threads.record_readers('brand', 'b0000000-0000-4000-8000-000000000001', null)) $q$, 50),
  ('project PERF-P1', $q$ select cardinality(threads.record_readers('project', 'f9200000-0000-4000-8000-000000000001', null)) $q$, 50),
  ('page people', $q$ select cardinality(threads.record_readers('page', null, 'people')) $q$, 50),
  ('page tasks', $q$ select cardinality(threads.record_readers('page', null, 'tasks')) $q$, 50),
  ('person (the Employee)', $q$ select cardinality(threads.record_readers('person', 'a0000000-0000-4000-8000-000000000010', null)) $q$, 50),
  ('opportunity (person by person)', $q$ select cardinality(threads.record_readers('opportunity', (select id from public.opportunities order by code limit 1), null)) $q$, null)
) x (what, q, bound);
-- The reader counts, once each (as the owner).
update perf_results r set info = (case r.what
    when 'task KG-1001' then cardinality(threads.record_readers('task', 'd0000000-0000-4000-8000-000000000001', null))
    when 'brand Demo Foods' then cardinality(threads.record_readers('brand', 'b0000000-0000-4000-8000-000000000001', null))
    when 'project PERF-P1' then cardinality(threads.record_readers('project', 'f9200000-0000-4000-8000-000000000001', null))
    when 'page people' then cardinality(threads.record_readers('page', null, 'people'))
    when 'page tasks' then cardinality(threads.record_readers('page', null, 'tasks'))
    when 'person (the Employee)' then cardinality(threads.record_readers('person', 'a0000000-0000-4000-8000-000000000010', null))
    else cardinality(threads.record_readers('opportunity', (select id from public.opportunities order by code limit 1), null)) end)::text || ' readers'
where r.phase = 'readers (200 people)';

-- ---- audit: about 6,000 rows, 1,000 of them remark-table rows ----------------------------------------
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
insert into public.threads (id, record_type, record_id, page_key, type)
select md5('perf-thread-' || g)::uuid, 'task', md5('perf-task-' || g)::uuid, 'tasks', 'note' from generate_series(1, 250) g;
insert into public.thread_participants (thread_id, person_id, role)
select md5('perf-thread-' || g)::uuid, 'a0000000-0000-4000-8000-000000000001', 'raiser' from generate_series(1, 250) g;
insert into public.thread_messages (thread_id, author_id, body)
select md5('perf-thread-' || g)::uuid, 'a0000000-0000-4000-8000-000000000001', 'Message ' || m
from generate_series(1, 250) g cross join generate_series(1, 2) m;
-- Changes to the Portal Admin's tables, so its page has rows.
update public.settings set value = value where key in (select key from public.settings order by key limit 3);
update public.services set active = active;
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date)
select md5('perf-brand-' || g)::uuid, 'a0000000-0000-4000-8000-000000000001', 'observer', '2026-01-01' from generate_series(1, 1000) g;
insert into public.task_events (task_id, kind) select md5('perf-task-' || g)::uuid, 'perf_note' from generate_series(1, 1000) g;
insert into public.calls (kind, scheduled_at, brand_id) select 'account_review', now(), md5('perf-brand-' || g)::uuid from generate_series(1, 1000) g;
set local client_min_messages = error;
analyze public.brands, public.tasks, public.people;
set local client_min_messages = notice;
select (select count(*) from public.audit_log) as audit_rows,
       (select count(*) from public.audit_log
        where table_name in ('threads', 'thread_messages', 'thread_participants', 'message_reactions', 'attachments')) as remark_table_rows,
       (select count(*) from public.audit_log where table_name = any (private.portal_admin_audit_tables()::text[])) as portal_admin_rows;

insert into perf_results (phase, n, who, what, ms, bound)
select 'audit', u.n, u.who, x.what, pg_temp.ms(u.id, x.q, 5), x.bound
from perf_users u
cross join (values
  ('latest 50', $q$ select count(x) from (select id, at, table_name, action from public.audit_log order by at desc, id desc limit 50) x $q$, 100::numeric),
  ('latest 50 (no table filter)', $q$ select count(x) from (select id from public.audit_log order by at desc, id desc limit 50) x $q$, null),
  ('next 50 (keyset)', $q$ select count(x) from (select id from public.audit_log
                         where (at, id) < (select at, id from public.audit_log order by at desc, id desc offset 49 limit 1)
                         order by at desc, id desc limit 50) x $q$, 100),
  ('latest 50 of its tables', $q$ select count(x) from (select id from public.audit_log
                         where table_name in ('alert_rules', 'allowed_email_domains', 'business_units', 'departments', 'imports',
                                              'integration_connections', 'role_profiles', 'sectors', 'services', 'settings')
                         order by at desc, id desc limit 50) x $q$, 100),
  ('count (whole table)', 'select count(*) from public.audit_log', null)
) x (what, q, bound)
where (u.who = 'founder' and x.what in ('latest 50', 'next 50 (keyset)', 'count (whole table)'))
   or (u.who = 'admin' and x.what in ('latest 50 of its tables', 'latest 50 (no table filter)', 'count (whole table)'));

-- ---- child tables with the large fixture --------------------------------------------------------------
insert into perf_results (phase, n, who, what, ms, bound)
select 'children', u.n, u.who, x.what, pg_temp.ms(u.id, x.q, 5), 100
from perf_users u
cross join (values
  ('brand_members', 'select count(*) from public.brand_members'),
  ('task_events', 'select count(*) from public.task_events'),
  ('calls', 'select count(*) from public.calls')
) x (what, q);

\pset pager off
\echo
\echo == record_readers (median ms of 5, as the owner)
select what, ms, bound as bound_ms, info from perf_results where phase like 'readers%' order by bound nulls last, what;
\echo == audit_log (median ms of 5)
select who, what, ms, bound as bound_ms from perf_results where phase = 'audit' order by n, what;
\echo == child tables, large fixture (median ms of 5 per user)
select what, string_agg(who || ' ' || ms, ', ' order by n) as per_user, max(ms) as worst_ms, max(bound) as bound_ms
from perf_results where phase = 'children' group by what order by what;

do $$
declare over int; total int; v text;
begin
  select count(*) filter (where ms >= bound), count(*) filter (where bound is not null),
         string_agg(phase || ' ' || who || ' ' || what || ' ' || ms || ' ms (bound ' || bound || ')', '; ') filter (where ms >= bound)
  into over, total, v from perf_results;
  if over > 0 then
    raise exception 'PERF FAIL: % of % timings over their bound: %', over, total, v;
  end if;
  raise notice 'PERF PASS: all % bounded timings within their bounds (rolled back, nothing kept)', total;
end $$;
rollback;

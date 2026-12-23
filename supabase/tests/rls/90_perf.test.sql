-- P1-T04p: access check performance (read side), 02c_rls_perf.
-- The select policies of tasks, brands, projects, opportunities and audit_log decide from the caller's
-- reach computed once per statement (private.reach_* sets, (select my_role()), (select
-- current_person_id())), not from a helper call per row. This file holds them to:
--   1. shape: no per-row reach helper in those policies; the reach sets are definer, stable, search_path
--      set, executable by authenticated (the policies call them as the querying user), not by anon;
--   2. the same answer as the row helpers they replace (can_see_task_row, can_see_brand_row,
--      can_see_project_row, can_see_opportunity_row, can_see_audit_row), row by row, for the 14 seeded
--      users, someone signed in without a person, and fixtures that use every reach path;
--   3. per-statement cost: the number of current_person_id() calls in a read does not grow with the
--      rows read (pg_stat_xact_user_functions, deterministic), and a search that matches only hidden
--      rows makes the same calls as one that matches nothing (no timing oracle);
-- The wall-clock bounds (every role's search under 1 s and the 50-row tasks list under 500 ms with
-- 4,000 brands hidden from the AM; under 100 ms on the seed) depend on the machine, so they are not
-- here: supabase/perf/90_perf_timing.sql, run on demand and before releases with scripts/perf.sh.
-- Fixtures are fictional and inserted as postgres in this rolled-back transaction.
begin;
select plan(19);
set local statement_timeout = 0;
set local track_functions = 'all';

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users values
  (1, 'founder', 'a0000000-0000-4000-8000-000000000001'), (2, 'bh', 'a0000000-0000-4000-8000-000000000002'),
  (3, 'dmh', 'a0000000-0000-4000-8000-000000000003'), (4, 'oh', 'a0000000-0000-4000-8000-000000000004'),
  (5, 'hos', 'a0000000-0000-4000-8000-000000000005'), (6, 'exec', 'a0000000-0000-4000-8000-000000000006'),
  (7, 'ops', 'a0000000-0000-4000-8000-000000000007'), (8, 'am', 'a0000000-0000-4000-8000-000000000008'),
  (9, 'tl', 'a0000000-0000-4000-8000-000000000009'), (10, 'emp', 'a0000000-0000-4000-8000-000000000010'),
  (11, 'hr', 'a0000000-0000-4000-8000-000000000011'), (12, 'talent', 'a0000000-0000-4000-8000-000000000012'),
  (13, 'fin', 'a0000000-0000-4000-8000-000000000013'), (14, 'admin', 'a0000000-0000-4000-8000-000000000014'),
  (15, 'nobody', '0f000000-0000-4000-8000-0000000000ff');   -- signed in, linked to no person
grant select on users to authenticated;

-- ids(person, sql): the sorted ids a statement returns, read as that person (RLS applies).
create function pg_temp.ids(p uuid, q text) returns uuid[] language plpgsql as $$
declare r uuid[];
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute q into r;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return coalesce(r, '{}');
end $$;
-- helper_ids(person, sql): the same, as postgres (no RLS) with that person's claims, so the row helper
-- decides for every row.
create function pg_temp.helper_ids(p uuid, q text) returns uuid[] language plpgsql as $$
declare r uuid[];
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute q into r;
  perform set_config('request.jwt.claims', '', true);
  return coalesce(r, '{}');
end $$;
-- mismatch(table, policy sql, helper sql): 'who: +id' (policy only) or 'who: -id' (helper only).
create function pg_temp.mismatch(p_policy text, p_helper text) returns setof text language plpgsql as $$
declare u record; a uuid[]; b uuid[];
begin
  for u in select * from pg_temp.users order by n loop
    a := pg_temp.ids(u.id, p_policy);
    b := pg_temp.helper_ids(u.id, p_helper);
    return query select u.who || ': +' || x from unnest(a) x where x <> all (b)
                 union all select u.who || ': -' || x from unnest(b) x where x <> all (a);
  end loop;
end $$;
-- calls(person, sql): function calls the statement makes, as that person: {"fn": calls, ...}.
create function pg_temp.calls(p uuid, q text) returns jsonb language plpgsql as $$
declare before jsonb; after jsonb; c bigint;
begin
  select coalesce(jsonb_object_agg(f.schemaname || '.' || f.funcname, f.calls), '{}') into before from pg_stat_xact_user_functions f;
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute q into c;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  select coalesce(jsonb_object_agg(f.schemaname || '.' || f.funcname, f.calls - coalesce((before ->> (f.schemaname || '.' || f.funcname))::bigint, 0))
                  filter (where f.calls - coalesce((before ->> (f.schemaname || '.' || f.funcname))::bigint, 0) > 0), '{}')
  into after from pg_stat_xact_user_functions f
  where f.funcname not in ('set_config', 'calls');
  return after;
end $$;
-- signed_out_count(sql): the count a statement returns as authenticated without claims.
create function pg_temp.signed_out_count(q text) returns bigint language plpgsql as $$
declare c bigint;
begin
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role authenticated';
  execute q into c;
  execute 'reset role';
  return c;
end $$;
create function pg_temp.cpi(p uuid, q text) returns int language sql as $$
  select coalesce((pg_temp.calls(p, q) ->> 'public.current_person_id')::int, 0);
$$;
-- =====================================================================================================
-- 1. Shape
-- =====================================================================================================
select is_empty(
  $$ select tablename::text from pg_policies
     where schemaname = 'public' and cmd = 'SELECT' and tablename in ('tasks', 'brands', 'projects', 'opportunities', 'audit_log')
       and qual ~ '(can_see_task_row|can_see_brand_row|can_see_project_row|can_see_opportunity_row|in_line_of|delivery_brand|work_department_ids)\(' $$,
  'tasks, brands, projects, opportunities, audit_log: the select policy calls no per-row reach helper');
select is(
  (select array_agg(tablename::text order by tablename) from pg_policies
   where schemaname = 'public' and cmd = 'SELECT' and qual ~ 'private\.reach_'),
  '{brands,projects,tasks}'::text[],
  'the reach sets are used by the select policies of brands, projects and tasks');
select is(
  (select coalesce(array_agg(p.proname::text order by p.proname), '{}') from pg_proc p
   where p.pronamespace = 'private'::regnamespace and p.proname like 'reach\_%'
     and p.prosecdef and p.provolatile = 's' and p.proretset and p.prorettype = 'uuid'::regtype and p.pronargs = 0
     and p.proconfig = array['search_path=public, pg_temp']
     and has_function_privilege('authenticated', p.oid, 'EXECUTE')
     and not has_function_privilege('anon', p.oid, 'EXECUTE')
     and not has_function_privilege('public', p.oid, 'EXECUTE')),
  '{reach_brands,reach_delivery_brands,reach_line_people,reach_project_teams,reach_projects,reach_work_departments,reach_work_units}'::text[],
  'the 7 reach sets: no arguments, setof uuid, definer, stable, search_path = public, pg_temp; authenticated may run them, anon and PUBLIC may not');
select is(
  (select count(*)::int from private.reach_line_people()) + (select count(*)::int from private.reach_work_departments())
  + (select count(*)::int from private.reach_work_units()) + (select count(*)::int from private.reach_brands())
  + (select count(*)::int from private.reach_delivery_brands()) + (select count(*)::int from private.reach_project_teams())
  + (select count(*)::int from private.reach_projects()),
  0, 'signed out (no request.jwt.claims): every reach set is empty');

-- =====================================================================================================
-- Fixtures (fictional): every reach path the seed leaves unused
-- =====================================================================================================
-- Contract services: social media on b5 (live), creator production on b5 (ended yesterday), video
-- production on b3, SEO on b2 under a cancelled contract, e-commerce on b6 (draft, ends in 30 days),
-- performance marketing on b1 (paused, ends today).
insert into public.contracts (id, brand_id, pricing_model, status, start_on) values
  ('9a000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000005', 'retainer', 'active', '2026-01-01'),
  ('9a000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000003', 'retainer', 'active', '2026-01-01'),
  ('9a000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000002', 'retainer', 'cancelled', '2026-01-01'),
  ('9a000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000006', 'project', 'draft', '2026-01-01'),
  ('9a000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000001', 'retainer', 'paused', '2026-01-01');
insert into public.contract_services (id, contract_id, service_id, end_on)
select v.id::uuid, v.c::uuid, s.id, work.local_date(now()) + v.e
from (values
  ('9a010000-0000-4000-8000-000000000001', '9a000000-0000-4000-8000-000000000001', 'social_media', null::int),
  ('9a010000-0000-4000-8000-000000000002', '9a000000-0000-4000-8000-000000000001', 'creator_production', -1),
  ('9a010000-0000-4000-8000-000000000003', '9a000000-0000-4000-8000-000000000002', 'video_production', null),
  ('9a010000-0000-4000-8000-000000000004', '9a000000-0000-4000-8000-000000000003', 'seo_ai_search', null),
  ('9a010000-0000-4000-8000-000000000005', '9a000000-0000-4000-8000-000000000004', 'ecommerce', 30),
  ('9a010000-0000-4000-8000-000000000006', '9a000000-0000-4000-8000-000000000005', 'performance_marketing', 0)
) v (id, c, code, e) join public.services s on s.code = v.code;
-- Grants: the Sales executive on b4 (live), Finance on b3 (expired), Talent on b2 (expires tomorrow);
-- a department grant of performance ads to the TL; project grants below.
insert into public.access_grants (id, person_id, scope_type, scope_id, expires_at) values
  ('9a020000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000006', 'brand', 'b0000000-0000-4000-8000-000000000004', null),
  ('9a020000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000013', 'brand', 'b0000000-0000-4000-8000-000000000003', now() - interval '1 day'),
  ('9a020000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000012', 'brand', 'b0000000-0000-4000-8000-000000000002', now() + interval '1 day');
insert into public.access_grants (id, person_id, scope_type, scope_id)
select '9a020000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000009', 'department', d.id
from public.departments d where d.code = 'performance_ads';
-- Memberships: HR on b1 (ended yesterday), Talent on b5 (ends today).
insert into public.brand_members (id, brand_id, person_id, role_on_brand, department_id, from_date, to_date)
select v.id::uuid, v.b::uuid, v.p::uuid, 'observer', d.id, '2026-01-01', work.local_date(now()) + v.e
from (values
  ('9a030000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000011', -1),
  ('9a030000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000012', 0)
) v (id, b, p, e) cross join (select id from public.departments where code = 'social_media') d;
-- Projects: P1 on b3 (social media) owned by the Employee, the Sales executive and HR members; P2
-- internal (tech) owned by the Portal Admin (not a project role), an expired grant to the DMH; P3 on b6
-- (SEO) owned by the Business Head, live grants to Sales Ops and the Portal Admin.
insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id)
select v.id::uuid, v.code, v.b::uuid, d.unit_id, d.id, v.name, v.kind::public.project_kind, v.o::uuid
from (values
  ('9a040000-0000-4000-8000-000000000001', 'T90-P1', 'b0000000-0000-4000-8000-000000000003', 'social_media', 'T90 social push', 'campaign', 'a0000000-0000-4000-8000-000000000010'),
  ('9a040000-0000-4000-8000-000000000002', 'T90-P2', null, 'tech', 'T90 tool', 'internal', 'a0000000-0000-4000-8000-000000000014'),
  ('9a040000-0000-4000-8000-000000000003', 'T90-P3', 'b0000000-0000-4000-8000-000000000006', 'seo', 'T90 seo', 'seo', 'a0000000-0000-4000-8000-000000000002')
) v (id, code, b, dept, name, kind, o) join public.departments d on d.code = v.dept;
insert into public.project_members (id, project_id, person_id) values
  ('9a050000-0000-4000-8000-000000000001', '9a040000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000006'),
  ('9a050000-0000-4000-8000-000000000002', '9a040000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000011');
insert into public.access_grants (id, person_id, scope_type, scope_id, expires_at) values
  ('9a020000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000007', 'project', '9a040000-0000-4000-8000-000000000003', null),
  ('9a020000-0000-4000-8000-000000000012', 'a0000000-0000-4000-8000-000000000003', 'project', '9a040000-0000-4000-8000-000000000002', now() - interval '1 day'),
  ('9a020000-0000-4000-8000-000000000013', 'a0000000-0000-4000-8000-000000000014', 'project', '9a040000-0000-4000-8000-000000000003', null);
-- People: a chain of 7 below the Employee (c1 reports to the Employee, c2 to c1, ...), so the line
-- reaches c5 from the TL and c6 from the Employee but no further (6 levels); and a cycle c8 <-> c9.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status)
select ('9a060000-0000-4000-8000-00000000000' || n)::uuid, 't90.chain' || n || '@kigantoglobal.test', 'T90 Chain ' || n,
       'employee', d.unit_id, d.id, null, 'active'
from generate_series(1, 9) n cross join (select id, unit_id from public.departments where code = 'finance') d;
update public.people set manager_id = 'a0000000-0000-4000-8000-000000000010' where id = '9a060000-0000-4000-8000-000000000001';
update public.people c set manager_id = ('9a060000-0000-4000-8000-00000000000' || (right(c.id::text, 1)::int - 1))::uuid
where c.id in (select ('9a060000-0000-4000-8000-00000000000' || n)::uuid from generate_series(2, 7) n);
update public.people set manager_id = '9a060000-0000-4000-8000-000000000009' where id = '9a060000-0000-4000-8000-000000000008';
update public.people set manager_id = '9a060000-0000-4000-8000-000000000008' where id = '9a060000-0000-4000-8000-000000000009';
-- Tasks: on each project, on the contract brands, assigned to Talent (HR's report), and one per chain
-- person; Founder to Founder otherwise, department finance unless named.
insert into public.tasks (id, key, title, brand_id, project_id, unit_id, department_id, assigned_by, assignee_id, due_at)
select v.id::uuid, v.k, 'T90 ' || v.k, v.b::uuid, v.p::uuid, d.unit_id, d.id, 'a0000000-0000-4000-8000-000000000001',
       coalesce(v.a::uuid, 'a0000000-0000-4000-8000-000000000001'), now() + interval '7 days'
from (values
  ('9a070000-0000-4000-8000-000000000001', 'T90-1', 'b0000000-0000-4000-8000-000000000003', '9a040000-0000-4000-8000-000000000001', 'social_media', null),
  ('9a070000-0000-4000-8000-000000000002', 'T90-2', 'b0000000-0000-4000-8000-000000000006', '9a040000-0000-4000-8000-000000000003', 'seo', null),
  ('9a070000-0000-4000-8000-000000000003', 'T90-3', null, '9a040000-0000-4000-8000-000000000002', 'tech', null),
  ('9a070000-0000-4000-8000-000000000004', 'T90-4', 'b0000000-0000-4000-8000-000000000005', null, 'studio', 'a0000000-0000-4000-8000-000000000012'),
  ('9a070000-0000-4000-8000-000000000005', 'T90-5', 'b0000000-0000-4000-8000-000000000002', null, 'finance', null),
  ('9a070000-0000-4000-8000-000000000006', 'T90-6', 'b0000000-0000-4000-8000-000000000004', null, 'finance', null),
  ('9a070000-0000-4000-8000-000000000007', 'T90-7', 'b0000000-0000-4000-8000-000000000001', null, 'finance', null)
) v (id, k, b, p, dept, a) join public.departments d on d.code = v.dept;
insert into public.tasks (id, key, title, unit_id, department_id, assigned_by, assignee_id, due_at)
select ('9a070000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, 'T90-C' || n, 'T90 chain ' || n, d.unit_id, d.id,
       'a0000000-0000-4000-8000-000000000001', ('9a060000-0000-4000-8000-00000000000' || n)::uuid, now() + interval '7 days'
from generate_series(1, 9) n cross join (select id, unit_id from public.departments where code = 'finance') d;
-- 200 brands hidden from the AM (their AM is a second, fictional Account Manager: P1-T04b 05c lets
-- account_manager_id name only an Account Manager) and 200 tasks on them (Founder to Founder, social media,
-- so the TL's department reaches them).
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status)
select '9a0a0000-0000-4000-8000-000000000001', 't90.am2@kigantoglobal.test', 'T90 Second AM', 'account_manager',
       d.unit_id, d.id, 'a0000000-0000-4000-8000-000000000005', 'active'
from public.departments d where d.code = 'account_management';
insert into public.brands (id, slug, name, kind, status, account_manager_id)
select md5('t90-brand-' || g)::uuid, 'zzh-' || g, 'ZZH hidden ' || g, 'client', 'active', '9a0a0000-0000-4000-8000-000000000001'
from generate_series(1, 200) g;
insert into public.tasks (id, key, title, brand_id, unit_id, department_id, assigned_by, assignee_id, due_at)
select md5('t90-task-' || g)::uuid, 'ZZT-' || g, 'ZZH hidden task zzh-' || g, md5('t90-brand-' || g)::uuid, d.unit_id, d.id,
       'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', now() + interval '7 days'
from generate_series(1, 200) g cross join (select id, unit_id from public.departments where code = 'social_media') d;
analyze public.brands; analyze public.tasks; analyze public.people;

-- =====================================================================================================
-- 2. The same rows as the row helpers, user by user
-- =====================================================================================================
select is_empty(
  $$ select * from pg_temp.mismatch(
       'select array_agg(id order by id) from public.tasks',
       'select array_agg(id order by id) from public.tasks t
        where public.can_see_task_row(t.assignee_id, t.reviewer_id, t.assigned_by, t.department_id, t.brand_id, t.project_id)') $$,
  'tasks: the policy shows each user exactly the rows can_see_task_row gives them');
select is_empty(
  $$ select * from pg_temp.mismatch(
       'select array_agg(id order by id) from public.brands',
       'select array_agg(id order by id) from public.brands b where public.can_see_brand_row(b.id, b.account_manager_id)') $$,
  'brands: exactly the rows of can_see_brand_row');
select is_empty(
  $$ select * from pg_temp.mismatch(
       'select array_agg(id order by id) from public.projects',
       'select array_agg(id order by id) from public.projects p
        where public.can_see_project_row(p.id, p.owner_id, p.brand_id, p.department_id, p.unit_id)') $$,
  'projects: exactly the rows of can_see_project_row');
select is_empty(
  $$ select * from pg_temp.mismatch(
       'select array_agg(id order by id) from public.opportunities',
       'select array_agg(id order by id) from public.opportunities o where public.can_see_opportunity_row(o.owner_id, o.account_manager_id)') $$,
  'opportunities: exactly the rows of can_see_opportunity_row');
-- audit_log ids are bigint: compared through md5(id) as a uuid.
select is_empty(
  $$ select * from pg_temp.mismatch(
       'select array_agg(md5(id::text)::uuid order by id) from public.audit_log',
       'select array_agg(md5(id::text)::uuid order by id) from public.audit_log a where public.can_see_audit_row(a.table_name)') $$,
  'audit_log: exactly the rows of can_see_audit_row');
-- The lookup form the child tables use (can_see_task(id)) agrees with the policy.
select is_empty(
  $$ select * from pg_temp.mismatch(
       'select array_agg(id order by id) from public.tasks',
       'select array_agg(id order by id) from public.tasks t where public.can_see_task(t.id)') $$,
  'tasks: can_see_task(id), the lookup form of child tables, gives each user exactly the rows the policy shows');
-- The helpers themselves are unchanged in meaning: the content check still follows the policy.
select is_empty(
  $$ select * from pg_temp.mismatch(
       'select array_agg(id order by id) from public.tasks',
       'select array_agg(id order by id) from public.tasks t where public.can_see_record(''task'', t.id)') $$,
  'tasks: can_see_record(''task'', id) gives each user exactly the rows the policy shows');
select is_empty(
  $$ select * from pg_temp.mismatch(
       'select array_agg(id order by id) from public.brands',
       'select array_agg(id order by id) from public.brands b where public.can_see_record(''brand'', b.id)') $$,
  'brands: can_see_record(''brand'', id) gives each user exactly the rows the policy shows');
select is_empty(
  $$ select * from pg_temp.mismatch(
       'select array_agg(id order by id) from public.projects',
       'select array_agg(id order by id) from public.projects p where public.can_see_record(''project'', p.id)') $$,
  'projects: can_see_record(''project'', id) gives each user exactly the rows the policy shows');
-- The fixtures reach what they are meant to (so the parity above is not vacuous).
-- am=6: the seed's AM (a08) is the AM of all six seed brands since P1-T04b (b5 and b6 moved to a08), so the
-- AM sees the six T90 tasks on seed brands (T90-1, 2, 4, 5, 6, 7).
select is(
  (select string_agg(u.who || '=' || cardinality(pg_temp.ids(u.id, 'select array_agg(id) from public.tasks where key like ''T90-%''')), ' ' order by u.n)
   from pg_temp.users u),
  'founder=16 bh=16 dmh=8 oh=4 hos=0 exec=2 ops=1 am=6 tl=11 emp=10 hr=1 talent=2 fin=0 admin=0 nobody=0',
  'the T90 tasks per user: projects, contract brands, line (6 levels), grants, the cycle');

-- =====================================================================================================
-- 3. Per-statement cost: calls do not grow with rows; no timing oracle
-- =====================================================================================================
create temp table cost0 on commit drop as
select u.who, u.id,
       pg_temp.cpi(u.id, 'select count(*) from public.tasks') as tasks,
       pg_temp.cpi(u.id, 'select count(*) from public.brands') as brands,
       pg_temp.cpi(u.id, 'select count(*) from public.projects') as projects,
       pg_temp.cpi(u.id, 'select count(*) from public.search_records(''qqnomatchqq'', 10)') as search
from pg_temp.users u where u.n <= 14;
-- 800 more hidden brands and 800 more hidden tasks
insert into public.brands (id, slug, name, kind, status, account_manager_id)
select md5('t90-brand-' || g)::uuid, 'zzh-' || g, 'ZZH hidden ' || g, 'client', 'active', '9a0a0000-0000-4000-8000-000000000001'
from generate_series(201, 1000) g;
insert into public.tasks (id, key, title, brand_id, unit_id, department_id, assigned_by, assignee_id, due_at)
select md5('t90-task-' || g)::uuid, 'ZZT-' || g, 'ZZH hidden task zzh-' || g, md5('t90-brand-' || g)::uuid, d.unit_id, d.id,
       'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', now() + interval '7 days'
from generate_series(201, 1000) g cross join (select id, unit_id from public.departments where code = 'social_media') d;
analyze public.brands; analyze public.tasks;
select is_empty(
  $$ select c.who || ' ' || c.tasks || '/' || c.brands || '/' || c.projects || '/' || c.search || ' -> '
            || pg_temp.cpi(c.id, 'select count(*) from public.tasks') || '/' || pg_temp.cpi(c.id, 'select count(*) from public.brands') || '/'
            || pg_temp.cpi(c.id, 'select count(*) from public.projects') || '/'
            || pg_temp.cpi(c.id, 'select count(*) from public.search_records(''qqnomatchqq'', 10)')
     from pg_temp.cost0 c
     where (c.tasks, c.brands, c.projects, c.search) is distinct from (
            pg_temp.cpi(c.id, 'select count(*) from public.tasks'), pg_temp.cpi(c.id, 'select count(*) from public.brands'),
            pg_temp.cpi(c.id, 'select count(*) from public.projects'),
            pg_temp.cpi(c.id, 'select count(*) from public.search_records(''qqnomatchqq'', 10)')) $$,
  'current_person_id() calls per read (tasks, brands, projects, search) are the same with 800 more hidden brands and tasks, for all 14 users');
select is_empty(
  $$ select c.who || ': ' || c.search from pg_temp.cost0 c where c.search > 40 $$,
  'a search calls current_person_id() at most 40 times, whatever the user');
select is_empty(
  $$ select u.who from pg_temp.users u where u.n <= 14
       and pg_temp.calls(u.id, 'select count(*) from public.search_records(''zzh hidden'', 10)')
           is distinct from pg_temp.calls(u.id, 'select count(*) from public.search_records(''qqnomatchqq'', 10)') $$,
  'no timing oracle: a search that matches only hidden rows makes exactly the calls of one that matches nothing, for all 14 users');
select is(pg_temp.signed_out_count('select count(*) from public.search_records(''zzh hidden'', 10)'), 0::bigint,
  'signed out (authenticated without claims), the hidden needle finds nothing');
select is(
  pg_temp.ids('a0000000-0000-4000-8000-000000000008', 'select array_agg(id) from public.search_records(''zzh hidden'', 10)'),
  '{}'::uuid[], 'the AM finds none of the 1,000 hidden brands and tasks');

select * from finish();
rollback;

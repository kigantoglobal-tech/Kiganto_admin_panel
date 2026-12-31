-- P1-T04p and P1-T04q: access check performance (read side), 02c_rls_perf and 02d_rls_perf.
-- The select policies of tasks, brands, projects, opportunities and audit_log decide from the caller's
-- reach computed once per statement (private.reach_* sets, (select my_role()), (select
-- current_person_id())), not from a helper call per row; the child tables of those parents read the
-- parent's visible ids once per statement (private.visible_*, 02d). This file holds them to:
--   1. shape: no per-row reach helper in those policies; the reach sets are definer, stable, search_path
--      set, executable by authenticated (the policies call them as the querying user), not by anon;
--   2. the same answer as the row helpers they replace (can_see_task_row, can_see_brand_row,
--      can_see_project_row, can_see_opportunity_row, can_see_audit_row), row by row, for the 14 seeded
--      users, someone signed in without a person, and fixtures that use every reach path;
--   3. per-statement cost: the number of current_person_id() calls in a read does not grow with the
--      rows read (pg_stat_xact_user_functions, deterministic), and a search that matches only hidden
--      rows makes the same calls as one that matches nothing (no timing oracle);
--   4. (P1-T04q) the child tables: the same rows as the lookups they called before (can_see_brand,
--      can_see_task, can_see_project, can_see_opportunity), user by user;
--   5. (P1-T04q) threads.record_readers from the record's row (private.readers_of): the same readers as
--      P1-T09's person-by-person loop (threads.person_sees), for every record and page of the fixtures,
--      with people who are unlinked, banned, exited, past their exit date, and delegations;
--   6. (P1-T04q) thread_badges_for: visible keys as can_see_thread_record decides them; calls do not grow
--      with the number of task keys; private.readable_record_ids as can_read_record_content;
--   7. (P1-T04q) audit_log: the (at, id) indexes; private.reach_audit_tables() as can_see_audit_row; an
--      update that changes only last_read_at writes no audit row (P1-T09 security R2-L2); (round 2)
--      audit_log_select gives the rows of P1-T04b's 05d text, the Founder's latest-50 and keyset pages
--      make no content check when their rows are not remark rows (the planner walks the (at, id) index),
--      and the Portal Admin's branch is one set per statement;
--   8. (P1-T04q round 2) drift pins: the hand-written inverses of the reach rules (readers_of, the
--      *_holders, readable_record_ids) and the rules and policies they copy are pinned by md5, so a change
--      to either side fails here until both are reviewed (security L-2); no definer function or view
--      calls private.visible_* (security I-2);
--   9. (P5 speed, 20261227010000) every read policy: no function per row before a set, but for the tables named there with
--      the reason; the calls of a read do not grow with the rows of the tables that grow (remarks, alerts, posts, Studio
--      items, handoffs, blockers, updates, meetings, ads, hiring); the inbox walks its index. The same rows as before:
--      91_read_speed.
-- The 200 hidden brands and tasks are inserted after section 2, so the row-by-row parity reads only the
-- fixtures (P1-T04q).
-- The wall-clock bounds (every role's search under 1 s and the 50-row tasks list under 500 ms with
-- 4,000 brands hidden from the AM; under 100 ms on the seed; badges and readers under 50 ms) depend on
-- the machine, so they are not here: supabase/perf/*.sql, run on demand and before releases with
-- scripts/perf.sh.
-- Fixtures are fictional and inserted as postgres in this rolled-back transaction.
begin;
select plan(59);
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
  '{access_requests,ad_accounts,alerts,audit_log,blockers,brands,content_items,contract_services,contracts,creators,daily_update_items,daily_updates,department_summaries,employee_onboarding_items,handoffs,influencer_campaigns,invoices,kpi_measurements,kpi_targets,leave_requests,meetings,performance_reviews,person_setup_steps,projects,requisitions,seo_sites,service_pitches,setup_requests,social_accounts,sows,studio_items,task_templates,tasks,threads,work_sheet_columns,work_sheet_rows,work_sheets}'::text[],
  'the reach sets are used by the select policies of brands, projects and tasks (02c), audit_log (P1-T04q round 2), and of the tables of P5 speed');
select is(
  (select coalesce(array_agg(p.proname::text order by p.proname), '{}') from pg_proc p
   where p.pronamespace = 'private'::regnamespace and p.proname like 'reach\_%'
     and p.prosecdef and p.provolatile = 's' and p.proretset and p.prorettype = 'uuid'::regtype and p.pronargs = 0
     and p.proconfig = array['search_path=public, pg_temp']
     and has_function_privilege('authenticated', p.oid, 'EXECUTE')
     and not has_function_privilege('anon', p.oid, 'EXECUTE')
     and not has_function_privilege('public', p.oid, 'EXECUTE')),
  '{reach_access_people,reach_alerts_for_remarks,reach_brands,reach_campaign_creators,reach_checked_people,reach_delivery_brands,reach_home_departments,reach_hr_access_people,reach_line_meetings,reach_line_people,reach_managed_brands,reach_project_teams,reach_projects,reach_sales_handoffs,reach_service_contracts,reach_sows_by_line,reach_task_people,reach_work_departments,reach_work_units}'::text[],
  'the 19 reach sets of ids (7 of 02c, 7 of P5 speed, 2 of P5 cover, 2 of Q-48, 1 of Q-50): no arguments, setof uuid, definer, stable, search_path = public, pg_temp; authenticated may run them, anon and PUBLIC may not');
select is(
  (select count(*)::int from private.reach_line_people()) + (select count(*)::int from private.reach_work_departments())
  + (select count(*)::int from private.reach_work_units()) + (select count(*)::int from private.reach_brands())
  + (select count(*)::int from private.reach_delivery_brands()) + (select count(*)::int from private.reach_project_teams())
  + (select count(*)::int from private.reach_projects())
  + (select count(*)::int from private.reach_alert_posts()) + (select count(*)::int from private.covered_by_me('approvals')) + (select count(*)::int from private.reach_campaign_creators())
  + (select count(*)::int from private.reach_home_departments()) + (select count(*)::int from private.reach_sales_handoffs()) + (select count(*)::int from private.reach_line_meetings())
  + (select count(*)::int from private.reach_managed_brands()) + (select count(*)::int from private.reach_alerts_for_remarks())
  + (select count(*)::int from private.reach_service_contracts()) + (select count(*)::int from private.reach_sows_by_line())
  + (select count(*)::int from private.reach_scorecards()) + (select count(*)::int from private.reach_no_money_kpis())
  + (select count(*)::int from private.reach_pages()) + (select count(*)::int from private.reach_alert_rules())
  + (select count(*)::int from private.reach_alert_steps()) + (select count(*)::int from private.contract_service_facts()),
  0, 'signed out (no request.jwt.claims): every reach set is empty');

-- =====================================================================================================
-- Fixtures (fictional): every reach path the seed leaves unused
-- =====================================================================================================
-- The seeded AM (a08) is the AM of all six seed brands, as in P1-T04b's seed (05c lets account_manager_id
-- name only an Account Manager). On a seed from before P1-T04b this moves b5 (Head of Sales) and b6 (the
-- DMH) to a08; neither earlier value gave its holder anything (the AM branch needs the AM role, and the
-- Head of Sales reads every brand). On P1-T04b's seed it changes nothing.
update public.brands set account_manager_id = 'a0000000-0000-4000-8000-000000000008'
where id in ('b0000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000006')
  and account_manager_id is distinct from 'a0000000-0000-4000-8000-000000000008';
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
  'founder=16 bh=16 dmh=8 oh=5 hos=0 exec=2 ops=1 am=6 tl=11 emp=10 hr=1 talent=2 fin=0 admin=0 nobody=0',
  'the T90 tasks per user: projects, contract brands, line (6 levels), grants, the cycle');

-- =====================================================================================================
-- 3. Per-statement cost: calls do not grow with rows; no timing oracle
-- =====================================================================================================
-- 200 brands hidden from the AM (their AM is a second, fictional Account Manager: P1-T04b 05c lets
-- account_manager_id name only an Account Manager) and 200 tasks on them (Founder to Founder, social media,
-- so the TL's department reaches them). Inserted here, after section 2, since P1-T04q: the row-by-row
-- parity above reads only the fixtures.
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
analyze public.brands; analyze public.tasks;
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
-- The two searches are measured interleaved, A B A B, and a user fails only when BOTH pairs differ (round 2,
-- the P1-T07 CI one-off on Talent): a needle-dependent count shows in every pair, while a plan change in
-- the helpers' own queries between two statements (auto-analyze, a relcache invalidation) moves one pair
-- at most. The failure row names the functions whose counts differ, hidden/nothing, per pair.
create function pg_temp.calls_diff(a jsonb, b jsonb) returns text language sql as $$
  select coalesce(string_agg(z.k || ' ' || coalesce(a ->> z.k, '0') || '/' || coalesce(b ->> z.k, '0'), ', ' order by z.k), '')
  from (select jsonb_object_keys(a) k union select jsonb_object_keys(b)) z
  where (a ->> z.k) is distinct from (b ->> z.k);
$$;
create function pg_temp.oracle_pairs() returns setof text language plpgsql as $$
declare u record; a1 jsonb; b1 jsonb; a2 jsonb; b2 jsonb;
begin
  for u in select * from pg_temp.users where n <= 14 order by n loop
    a1 := pg_temp.calls(u.id, 'select count(*) from public.search_records(''zzh hidden'', 10)');
    b1 := pg_temp.calls(u.id, 'select count(*) from public.search_records(''qqnomatchqq'', 10)');
    a2 := pg_temp.calls(u.id, 'select count(*) from public.search_records(''zzh hidden'', 10)');
    b2 := pg_temp.calls(u.id, 'select count(*) from public.search_records(''qqnomatchqq'', 10)');
    if a1 is distinct from b1 and a2 is distinct from b2 then
      return next u.who || ': pair 1 {' || pg_temp.calls_diff(a1, b1) || '} pair 2 {' || pg_temp.calls_diff(a2, b2) || '}';
    end if;
  end loop;
end $$;
select is_empty(
  $$ select * from pg_temp.oracle_pairs() $$,
  'no timing oracle: a search that matches only hidden rows makes exactly the calls of one that matches nothing, for all 14 users (interleaved pairs)');
select is(pg_temp.signed_out_count('select count(*) from public.search_records(''zzh hidden'', 10)'), 0::bigint,
  'signed out (authenticated without claims), the hidden needle finds nothing');
select is(
  pg_temp.ids('a0000000-0000-4000-8000-000000000008', 'select array_agg(id) from public.search_records(''zzh hidden'', 10)'),
  '{}'::uuid[], 'the AM finds none of the 1,000 hidden brands and tasks');

-- =====================================================================================================
-- 4. Child tables (P1-T04q): the parent's visible ids once per statement, the same rows as before
-- =====================================================================================================
select is(
  (select coalesce(array_agg(p.proname::text order by p.proname), '{}') from pg_proc p
   where p.pronamespace = 'private'::regnamespace and p.proname like 'visible\_%'
     and not p.prosecdef and p.provolatile = 's' and p.proretset and p.prorettype = 'uuid'::regtype and p.pronargs = 0
     and p.proconfig = array['search_path=public, pg_temp']
     and has_function_privilege('authenticated', p.oid, 'EXECUTE')
     and not has_function_privilege('anon', p.oid, 'EXECUTE')
     and not has_function_privilege('public', p.oid, 'EXECUTE')),
  '{visible_ad_accounts,visible_brands,visible_competitors,visible_influencer_campaigns,visible_opportunities,visible_projects,visible_requisitions,visible_seo_sites,visible_social_accounts,visible_tasks}'::text[],
  'the 10 visible-id sets: invoker (the parent''s own select policy applies), stable, search_path set; authenticated only');
select is(
  (select array_agg(tablename::text order by tablename) from pg_policies
   where schemaname = 'public' and cmd = 'SELECT' and qual ~ 'private\.visible_'
     and qual !~ '(can_see_brand|can_see_task|can_see_project|can_see_opportunity)\('),
  '{ad_campaigns,ad_change_log,ad_creatives,ad_metrics_daily,ad_spend_intraday,alerts,blockers,brand_contacts,brand_links,brand_members,budget_plans,calls,campaign_creators,candidates,client_issues,client_report_deliveries,client_reports,competitor_snapshots,competitors,contracts,defects,evaluations,growth_plans,incidents,invoices,milestones,monthly_deliverables,onboarding_items,opportunity_stage_history,platform_access,project_members,proposals,recommendations,releases,requisition_events,seo_issues,seo_keywords,seo_metrics_daily,social_metrics_daily,sows,task_events,threads,tracking_checks}'::text[],
  'the 43 tables that hang on brands, tasks, projects, opportunities, SEO sites (P3-T06), ad and social accounts, campaigns, competitors and requisitions (P5 speed) read the parent''s visible ids and call no per-row lookup');
-- Child rows (fictional) under every fixture parent and 5 of the hidden brands and tasks.
create temp table t90_brands on commit drop as
select id from public.brands where slug not like 'zzh-%' or slug in ('zzh-1', 'zzh-2', 'zzh-3', 'zzh-4', 'zzh-5');
create temp table t90_tasks on commit drop as
select id from public.tasks where key not like 'ZZT-%' or key in ('ZZT-1', 'ZZT-2', 'ZZT-3', 'ZZT-4', 'ZZT-5');
grant select on t90_brands, t90_tasks to authenticated;
insert into public.brand_contacts (brand_id, name) select id, 'T90 contact' from t90_brands;
insert into public.brand_members (brand_id, person_id, role_on_brand, from_date)
select id, 'a0000000-0000-4000-8000-000000000001', 'observer', '2026-01-01' from t90_brands
on conflict do nothing;
insert into public.sows (id, brand_id, version)
select md5('t90-sow-' || b.id)::uuid, b.id, 90 + row_number() over (order by b.id) from t90_brands b;
insert into public.sow_items (id, sow_id, service_id, deliverable)
select md5('t90-sowi-' || b.id)::uuid, md5('t90-sow-' || b.id)::uuid, (select id from public.services where code = 'social_media'), 'T90 posts'
from t90_brands b;
insert into public.monthly_deliverables (brand_id, sow_item_id, month)
select b.id, md5('t90-sowi-' || b.id)::uuid, '2026-12-01' from t90_brands b;
insert into public.calls (kind, scheduled_at, brand_id) select 'account_review', now(), id from t90_brands;
insert into public.calls (kind, scheduled_at, opportunity_id) select 'sales_call', now(), id from public.opportunities;
insert into public.calls (kind, scheduled_at, owner_id) values
  ('sales_call', now(), 'a0000000-0000-4000-8000-000000000006'), ('sales_call', now(), 'a0000000-0000-4000-8000-000000000008'),
  ('sales_call', now(), 'a0000000-0000-4000-8000-000000000009');
insert into public.opportunity_stage_history (opportunity_id, to_stage) select id, 'contacted' from public.opportunities;
insert into public.growth_plans (opportunity_id, version, prepared_by, presented_by)
select o.id, 90 + g, case g when 1 then 'a0000000-0000-4000-8000-000000000009'::uuid when 2 then 'a0000000-0000-4000-8000-000000000008'::uuid end,
       case g when 3 then 'a0000000-0000-4000-8000-000000000006'::uuid end
from public.opportunities o cross join generate_series(1, 3) g;
insert into public.proposals (opportunity_id, version, prepared_by)
select o.id, 90 + g, case g when 1 then 'a0000000-0000-4000-8000-000000000009'::uuid when 2 then 'a0000000-0000-4000-8000-000000000006'::uuid end
from public.opportunities o cross join generate_series(1, 2) g;
insert into public.milestones (project_id, name, due_on) select id, 'T90 milestone', '2026-12-31' from public.projects;
insert into public.defects (project_id, title, severity, reported_on) select id, 'T90 defect', 'low', '2026-12-01' from public.projects;
insert into public.task_events (task_id, kind) select id, 't90_note' from t90_tasks;
-- child(table, before): the table's row ids as each user, against the rows the select policy gave before
-- P1-T04q (its old text, run as postgres with that user's claims). Ids, not whole rows: authenticated
-- reads only some columns of some tables (column grants).
create function pg_temp.child(p_table text, p_before text) returns setof text language sql as $$
  select * from pg_temp.mismatch(
    format('select array_agg(t.id order by t.id) from public.%I t', p_table),
    format('select array_agg(t.id order by t.id) from public.%I t where %s', p_table, p_before));
$$;
select is_empty(
  $$ select 'brand_contacts ' || x from pg_temp.child('brand_contacts', 'public.can_see_brand(t.brand_id)') x
     union all select 'brand_members ' || x from pg_temp.child('brand_members', 'public.can_see_brand(t.brand_id)') x
     union all select 'monthly_deliverables ' || x from pg_temp.child('monthly_deliverables',
       'public.my_role() <> ''sales_ops'' and public.can_see_brand(t.brand_id)') x $$,
  'brand children (brand_contacts, brand_members, monthly_deliverables): the same rows as can_see_brand(brand_id) gave, for every user');
select is_empty(
  $$ select 'calls ' || x from pg_temp.child('calls',
       'public.can_see_opportunity(t.opportunity_id) or public.can_see_brand(t.brand_id)
        or (public.my_role() in (''sales_exec'', ''account_manager'') and t.owner_id = public.current_person_id())') x
     union all select 'opportunity_stage_history ' || x from pg_temp.child('opportunity_stage_history', 'public.can_see_opportunity(t.opportunity_id)') x
     union all select 'growth_plans ' || x from pg_temp.child('growth_plans',
       'public.can_see_opportunity(t.opportunity_id)
        or (public.my_role() in (''team_lead'', ''account_manager'') and t.prepared_by = public.current_person_id())
        or (public.my_role() in (''account_manager'', ''sales_exec'') and t.presented_by = public.current_person_id())') x
     union all select 'proposals ' || x from pg_temp.child('proposals',
       'public.can_see_opportunity(t.opportunity_id)
        or (public.my_role() in (''team_lead'', ''account_manager'', ''sales_exec'') and t.prepared_by = public.current_person_id())') x $$,
  'calls and the opportunity children: the same rows as before (can_see_opportunity, can_see_brand, own rows), for every user');
select is_empty(
  $$ select 'milestones ' || x from pg_temp.child('milestones', 'public.can_see_project(t.project_id)') x
     union all select 'defects ' || x from pg_temp.child('defects', 'public.can_see_project(t.project_id)') x
     union all select 'project_members ' || x from pg_temp.child('project_members', 'public.can_see_project(t.project_id)') x
     union all select 'task_events ' || x from pg_temp.child('task_events', 'public.can_see_task(t.task_id)') x $$,
  'project children and task_events: the same rows as can_see_project(project_id) and can_see_task(task_id) gave, for every user');
select is(
  (select string_agg(u.who || '=' || cardinality(pg_temp.ids(u.id, 'select array_agg(t.id) from public.task_events t where t.kind = ''t90_note''')), ' ' order by u.n)
   from pg_temp.users u),
  (select string_agg(u.who || '=' || cardinality(pg_temp.ids(u.id, 'select array_agg(t.id) from public.tasks t where t.id in (select id from pg_temp.t90_tasks)')), ' ' order by u.n)
   from pg_temp.users u),
  'task_events: each user sees the events of exactly the fixture tasks they see');
select is(
  (select array_agg(c order by w) from (
     select u.who w, pg_temp.cpi(u.id, 'select count(*) from public.brand_contacts') c from pg_temp.users u where u.n <= 14) z),
  (select array_agg(c order by w) from (
     select u.who w, pg_temp.cpi(u.id, 'select count(*) from public.brands') c from pg_temp.users u where u.n <= 14) z),
  'brand_contacts: a read calls current_person_id() exactly as often as a read of brands (once per statement, not per row)');

-- =====================================================================================================
-- 5. threads.record_readers from the record's row (P1-T04q), against P1-T09's person-by-person loop
-- =====================================================================================================
select is(
  (select coalesce(array_agg(p.proname::text order by p.proname), '{}') from pg_proc p
   where p.pronamespace = 'private'::regnamespace
     and p.proname in ('readable_record_ids', 'signed_in_people', 'department_holders', 'unit_holders', 'work_department_holders',
                       'work_unit_holders', 'brand_reach_holders', 'delivery_holders', 'project_holders', 'line_holders', 'readers_of')
     and p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=public, pg_temp']
     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
     and not has_function_privilege('anon', p.oid, 'EXECUTE')
     and not has_function_privilege('public', p.oid, 'EXECUTE')),
  '{brand_reach_holders,delivery_holders,department_holders,line_holders,project_holders,readable_record_ids,readers_of,signed_in_people,unit_holders,work_department_holders,work_unit_holders}'::text[],
  'the 11 set-form building blocks: definer, stable, search_path set; nobody but the owner may run them');
-- People at the edges (fictional): a TL of social media who is banned, one with no login, one exited,
-- one whose exit date passed, an AM of a seeded brand who is banned; and delegations: the TL to Talent
-- (approvals, today), the exited TL to HR (approvals), the DMH to the Employee (ended yesterday).
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, exit_on, auth_user_id)
select v.id::uuid, 't90.edge' || right(v.id, 1) || '@kigantoglobal.test', 'T90 Edge ' || v.tag, v.role::public.app_role, d.unit_id, d.id,
       'a0000000-0000-4000-8000-000000000003', v.st::public.employment_status,
       case when v.ex then work.local_date(now()) - 1 end, case when v.linked then v.id::uuid end
from (values
  ('9a080000-0000-4000-8000-000000000001', 'banned TL', 'team_lead', 'social_media', 'active', false, true),
  ('9a080000-0000-4000-8000-000000000002', 'unlinked TL', 'team_lead', 'social_media', 'active', false, false),
  ('9a080000-0000-4000-8000-000000000003', 'exited TL', 'team_lead', 'social_media', 'exited', false, true),
  ('9a080000-0000-4000-8000-000000000004', 'exit passed TL', 'team_lead', 'social_media', 'active', true, true),
  ('9a080000-0000-4000-8000-000000000005', 'banned AM', 'account_manager', 'account_management', 'active', false, true)
) v (id, tag, role, dept, st, ex, linked) join public.departments d on d.code = v.dept;
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, banned_until)
select v.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pgtap-' || v.id || '@t90.example', now(),
       '{"provider": "google", "providers": ["google"]}'::jsonb, '{}'::jsonb, now(), now(), now() + interval '1 day'
from (values ('9a080000-0000-4000-8000-000000000001'), ('9a080000-0000-4000-8000-000000000005')) v (id);
update public.brands set account_manager_id = '9a080000-0000-4000-8000-000000000005' where id = 'b0000000-0000-4000-8000-000000000004';
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000012', work.local_date(now()), work.local_date(now()), '{approvals}'),
  ('9a080000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000011', work.local_date(now()) - 1, work.local_date(now()) + 1, '{approvals}'),
  ('a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000010', work.local_date(now()) - 5, work.local_date(now()) - 1, '{approvals}');
-- Lapsed grants and a lead without access (QA P1-T04q, security L-1), each held by someone no other path
-- reaches the record by: HR's department grant on tech (expired a minute ago) and the Sales executive's
-- unit grant on tech (expired an hour ago) would reach T90-3 and T90-P2; the Employee's brand grant on b4
-- (expired an hour ago) would reach b4 and T90-6; the exited TL leads SEO and still delegates approvals to
-- HR, which must not reach T90-2 (department_ids counts a delegation only from a lead with access).
insert into public.access_grants (id, person_id, scope_type, scope_id, expires_at) values
  ('9a020000-0000-4000-8000-000000000021', 'a0000000-0000-4000-8000-000000000011', 'department',
   (select id from public.departments where code = 'tech'), now() - interval '1 minute'),
  ('9a020000-0000-4000-8000-000000000022', 'a0000000-0000-4000-8000-000000000006', 'unit',
   (select id from public.business_units where code = 'tech'), now() - interval '1 hour'),
  ('9a020000-0000-4000-8000-000000000023', 'a0000000-0000-4000-8000-000000000010', 'brand',
   'b0000000-0000-4000-8000-000000000004', now() - interval '1 hour');
update public.departments set lead_person_id = '9a080000-0000-4000-8000-000000000003' where code = 'seo';
-- The Portal Admin with business rows written past the panel (P1-T04q round 3; P1-T07 round 2, P1-T17 D-1
-- residual and N-3): live department, unit and brand grants, a brand membership, approvals covers from the TL
-- (social media) and the DMH (head of agency), and a home department, all written as the owner. The real
-- rules (department_ids, unit_ids, can_see_brand_row, reach_brands) give the Portal Admin nothing from any of
-- them, so neither may the set form (20261224210000_02e).
insert into public.access_grants (id, person_id, scope_type, scope_id, expires_at) values
  ('9a020000-0000-4000-8000-000000000031', 'a0000000-0000-4000-8000-000000000014', 'department',
   (select id from public.departments where code = 'social_media'), null),
  ('9a020000-0000-4000-8000-000000000032', 'a0000000-0000-4000-8000-000000000014', 'unit',
   (select unit_id from public.departments where code = 'social_media'), null),
  ('9a020000-0000-4000-8000-000000000033', 'a0000000-0000-4000-8000-000000000014', 'brand',
   'b0000000-0000-4000-8000-000000000001', null);
insert into public.brand_members (id, brand_id, person_id, role_on_brand, from_date)
values ('9a030000-0000-4000-8000-000000000014', 'b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000014',
        'observer', '2026-01-01');
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000014', work.local_date(now()) - 1, work.local_date(now()) + 1, '{approvals}'),
  ('a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000014', work.local_date(now()) - 1, work.local_date(now()) + 1, '{approvals}');
update public.people set department_id = (select id from public.departments where code = 'social_media')
where id = 'a0000000-0000-4000-8000-000000000014';
-- loop_readers: P1-T09's record_readers, unchanged (everyone with a login and access, person_sees each).
create function pg_temp.loop_readers(p_type text, p_id uuid, p_page text) returns uuid[] language plpgsql as $$
declare v uuid[] := '{}'; r uuid;
begin
  for r in select p.id from public.people p where p.auth_user_id is not null and auth_hooks.person_has_access(p.id) order by p.id loop
    if threads.person_sees(r, p_type, p_id, p_page) then
      v := v || r;
    end if;
  end loop;
  return v;
end $$;
-- person_sees_calls(type, id, page): person_sees calls made by one record_readers call.
create function pg_temp.person_sees_calls(p_type text, p_id uuid, p_page text) returns bigint language plpgsql as $$
declare b bigint; a bigint;
begin
  select coalesce(sum(calls), 0) into b from pg_stat_xact_user_functions where schemaname = 'threads' and funcname = 'person_sees';
  perform threads.record_readers(p_type, p_id, p_page);
  select coalesce(sum(calls), 0) into a from pg_stat_xact_user_functions where schemaname = 'threads' and funcname = 'person_sees';
  return a - b;
end $$;
create temp table t90_records on commit drop as
select 'task'::text t, id, null::text pk from pg_temp.t90_tasks
union all select 'brand', id, null from pg_temp.t90_brands
union all select 'project', id, null from public.projects
union all select 'person', id, null from public.people
union all select 'page', null, pg.page_key from threads.pages() pg
union all select 'page', null, 'no-such-page'
union all select 'page', 'a0000000-0000-4000-8000-000000000001', 'people'
union all select v.t, '12345678-0000-4000-8000-000000000000', null from (values ('task'), ('brand'), ('project'), ('person')) v (t);
create temp table t90_readers on commit drop as
select r.*, threads.record_readers(r.t, r.id, r.pk) set_form, pg_temp.loop_readers(r.t, r.id, r.pk) loop_form from pg_temp.t90_records r;
select is_empty(
  $$ select t || ':' || coalesce(id::text, pk) || ' set ' || set_form::text || ' loop ' || loop_form::text
     from pg_temp.t90_readers where set_form is distinct from loop_form $$,
  'record_readers gives exactly the readers of P1-T09''s person_sees loop for every fixture task, brand, project, person and page (and missing ones)');
select is(
  (select count(*)::int from pg_temp.t90_readers where cardinality(set_form) = 0),
  6,
  'every record and page has readers but the 6 that do not exist (4 missing ids, an unknown page, a page with a record id)');
select is(
  (select count(distinct set_form)::int from pg_temp.t90_readers where t = 'task'), (select count(distinct loop_form)::int from pg_temp.t90_readers where t = 'task'),
  'the fixture tasks have as many distinct reader lists in both forms');
select cmp_ok(
  (select count(distinct set_form)::int from pg_temp.t90_readers where t = 'task'), '>=', 8,
  'and at least 8 different ones (the comparison is not between a few identical lists)');
select is(
  (select array[
     '9a080000-0000-4000-8000-000000000001' = any (threads.record_readers('task', '9a070000-0000-4000-8000-000000000001', null)),
     '9a080000-0000-4000-8000-000000000002' = any (threads.record_readers('task', '9a070000-0000-4000-8000-000000000001', null)),
     '9a080000-0000-4000-8000-000000000003' = any (threads.record_readers('task', '9a070000-0000-4000-8000-000000000001', null)),
     '9a080000-0000-4000-8000-000000000004' = any (threads.record_readers('task', '9a070000-0000-4000-8000-000000000001', null)),
     '9a080000-0000-4000-8000-000000000005' = any (threads.record_readers('brand', 'b0000000-0000-4000-8000-000000000004', null)),
     'a0000000-0000-4000-8000-000000000009' = any (threads.record_readers('task', '9a070000-0000-4000-8000-000000000001', null))]),
  array[false, false, false, false, false, true],
  'T90-1 (social media): not the banned, unlinked, exited or past-exit TLs, nor the banned AM on its brand; the TL yes');
select is(
  (select array[pg_temp.person_sees_calls('task', '9a070000-0000-4000-8000-000000000001', null),
                pg_temp.person_sees_calls('brand', 'b0000000-0000-4000-8000-000000000001', null),
                pg_temp.person_sees_calls('project', '9a040000-0000-4000-8000-000000000001', null),
                pg_temp.person_sees_calls('page', null, 'people'),
                pg_temp.person_sees_calls('person', 'a0000000-0000-4000-8000-000000000010', null)]),
  array[0, 0, 0, 0, 0]::bigint[],
  'record_readers for a task, brand, project, page or person makes no person_sees call (no claim switching)');
select is(
  (select array[
     'a0000000-0000-4000-8000-000000000011' = any (threads.record_readers('task', '9a070000-0000-4000-8000-000000000003', null)),
     'a0000000-0000-4000-8000-000000000006' = any (threads.record_readers('task', '9a070000-0000-4000-8000-000000000003', null)),
     'a0000000-0000-4000-8000-000000000006' = any (threads.record_readers('project', '9a040000-0000-4000-8000-000000000002', null)),
     'a0000000-0000-4000-8000-000000000010' = any (threads.record_readers('brand', 'b0000000-0000-4000-8000-000000000004', null)),
     'a0000000-0000-4000-8000-000000000010' = any (threads.record_readers('task', '9a070000-0000-4000-8000-000000000006', null)),
     'a0000000-0000-4000-8000-000000000011' = any (threads.record_readers('task', '9a070000-0000-4000-8000-000000000002', null)),
     'a0000000-0000-4000-8000-000000000004' = any (threads.record_readers('task', '9a070000-0000-4000-8000-000000000003', null))]),
  array[false, false, false, false, false, false, true],
  'lapsed department, unit and brand grants and a delegation from a lead without access give no reader; the OH''s live unit grant on tech does');
select is(
  (select array_agg(array['a0000000-0000-4000-8000-000000000014' = any (threads.record_readers(v.t, v.id::uuid, null)),
                          'a0000000-0000-4000-8000-000000000014' = any (pg_temp.loop_readers(v.t, v.id::uuid, null))] order by v.n)::text
   from (values (1, 'task', '9a070000-0000-4000-8000-000000000001'), (2, 'task', '9a070000-0000-4000-8000-000000000004'),
                (3, 'brand', 'b0000000-0000-4000-8000-000000000001'), (4, 'brand', 'b0000000-0000-4000-8000-000000000002'),
                (5, 'brand', 'b0000000-0000-4000-8000-000000000005'), (6, 'project', '9a040000-0000-4000-8000-000000000001')) v (n, t, id)),
  '{{f,f},{f,f},{f,f},{f,f},{f,f},{f,f}}',
  'the Portal Admin''s owner-written grants, membership, covers and home department make them a reader of nothing, in the set form as in person_sees (T90-1, T90-4, b1, b2, b5, T90-P1)');

-- =====================================================================================================
-- 6. thread_badges_for and readable_record_ids (P1-T04q)
-- =====================================================================================================
-- A remark on every fixture task, brand and project, the opportunities, two pages and a person.
insert into public.threads (record_type, record_id, page_key, type)
select 'task', id, 'tasks', 'note'::public.thread_type from pg_temp.t90_tasks
union all select 'brand', id, 'brands', 'note' from pg_temp.t90_brands
union all select 'project', id, 'projects', 'note' from public.projects
union all select 'opportunity', id, 'sales', 'note' from public.opportunities
union all select 'person', 'a0000000-0000-4000-8000-000000000010'::uuid, 'people', 'note'
union all select 'page', null, 'people', 'note' union all select 'page', null, 'tasks', 'note';
create temp table t90_keys on commit drop as
select jsonb_agg(jsonb_build_object('record_type', record_type, 'record_id', record_id, 'page_key', case when record_type = 'page' then page_key end)) keys
from (select distinct record_type, record_id, page_key from public.threads) z;
create temp table t90_task_keys on commit drop as
select (select jsonb_agg(jsonb_build_object('record_type', 'task', 'record_id', id)) from (select id from pg_temp.t90_tasks order by id limit 10) a) k10,
       (select jsonb_agg(jsonb_build_object('record_type', 'task', 'record_id', id)) from (select id from pg_temp.t90_tasks order by id limit 50) a) k50;
grant select on pg_temp.t90_task_keys, pg_temp.t90_keys to authenticated;
create function pg_temp.badge_keys(p uuid) returns text[] language plpgsql as $$
declare r text[];
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select array_agg(z.k order by z.k) into r from (
    select b.record_type || ':' || coalesce(b.record_id::text, b.page_key) k
    from public.thread_badges_for((select keys from pg_temp.t90_keys)) b where b.open_count > 0) z;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return coalesce(r, '{}');
end $$;
create function pg_temp.seen_keys(p uuid) returns text[] language plpgsql as $$
declare r text[];
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  select array_agg(z.k order by z.k) into r from (
    select distinct th.record_type || ':' || coalesce(th.record_id::text, th.page_key) k
    from public.threads th
    where public.can_see_thread_record(th.record_type, th.record_id, case when th.record_type = 'page' then th.page_key end)) z;
  perform set_config('request.jwt.claims', '', true);
  return coalesce(r, '{}');
end $$;
select is_empty(
  $$ select u.who from pg_temp.users u where pg_temp.badge_keys(u.id) is distinct from pg_temp.seen_keys(u.id) $$,
  'thread_badges_for counts remarks on exactly the keys can_see_thread_record lets each user read');
select cmp_ok(
  (select count(distinct pg_temp.badge_keys(u.id)::text)::int from pg_temp.users u), '>=', 8,
  'and the users see at least 8 different key sets (the comparison above is not vacuous)');
select is_empty(
  $$ select u.who || ' ' || pg_temp.calls(u.id, 'select count(*) from public.thread_badges_for((select k10 from pg_temp.t90_task_keys))')::text
            || ' vs ' || pg_temp.calls(u.id, 'select count(*) from public.thread_badges_for((select k50 from pg_temp.t90_task_keys))')::text
     from pg_temp.users u where u.n <= 14
       and pg_temp.calls(u.id, 'select count(*) from public.thread_badges_for((select k10 from pg_temp.t90_task_keys))')
           is distinct from pg_temp.calls(u.id, 'select count(*) from public.thread_badges_for((select k50 from pg_temp.t90_task_keys))') $$,
  'badges for 50 task keys with remarks make exactly the function calls of 10 keys, for all 14 users (no per-key content check)');
create function pg_temp.readable_bad(p uuid) returns text[] language plpgsql as $$
declare ty text; ids uuid[]; a uuid[]; b uuid[]; bad text[] := '{}';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  foreach ty in array array['task', 'brand', 'project', 'opportunity', 'person'] loop
    ids := case ty when 'task' then array(select id from pg_temp.t90_tasks) when 'brand' then array(select id from pg_temp.t90_brands)
                   when 'project' then array(select id from public.projects) when 'opportunity' then array(select id from public.opportunities)
                   else array(select id from public.people) end || array['12345678-0000-4000-8000-000000000000'::uuid, null];
    a := array(select distinct x from private.readable_record_ids(ty, ids) x order by 1);
    b := array(select distinct i from unnest(ids) i where i is not null and private.can_read_record_content(ty, i) order by 1);
    if a is distinct from b then bad := bad || ty; end if;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  return bad;
end $$;
select is_empty(
  $$ select u.who || ': ' || pg_temp.readable_bad(u.id)::text from pg_temp.users u where pg_temp.readable_bad(u.id) <> '{}' $$,
  'readable_record_ids gives exactly the ids can_read_record_content allows, for every user and type');
select is((select count(*)::int from private.readable_record_ids('task', array(select id from pg_temp.t90_tasks))), 0,
  'signed out (no claims), readable_record_ids returns nothing');

-- =====================================================================================================
-- 7. audit_log (P1-T04q): indexes for the latest page, the Portal Admin's tables as a set, read state
-- =====================================================================================================
select is(
  (select array_agg(indexname::text || ' ' || regexp_replace(indexdef, '^.* USING ', '') order by indexname) from pg_indexes
   where schemaname = 'public' and tablename = 'audit_log' and indexname in ('audit_log_at_id_idx', 'audit_log_table_at_id_idx')),
  array['audit_log_at_id_idx btree (at DESC, id DESC)', 'audit_log_table_at_id_idx btree (table_name, at DESC, id DESC)'],
  'audit_log: indexes on (at desc, id desc) and (table_name, at desc, id desc) for latest-first pages and keyset paging');
select is_empty(
  $$ select p.oid::regprocedure::text || ' cost ' || p.procost from pg_proc p
     where p.oid in ('public.can_see_thread_audit_row(text, uuid, jsonb, jsonb)'::regprocedure, 'public.can_see_audit_row(text)'::regprocedure,
                     coalesce(to_regprocedure('public.can_read_audit_content(bigint)'), 'public.can_see_audit_row(text)'::regprocedure))
       and p.procost <> 10000 $$,
  'the per-row audit_log checks are costed 10000, so the latest-first page walks the (at, id) index instead of checking every row');
select is_empty(
  $$ select u.who from pg_temp.users u
     where pg_temp.helper_ids(u.id, 'select array_agg(md5(t)::uuid order by t) from private.reach_audit_tables() t')
           is distinct from pg_temp.helper_ids(u.id, $q$ select array_agg(md5(t)::uuid order by t) from (
             select distinct table_name t from public.audit_log
             union select unnest(private.portal_admin_audit_tables())::text union select 'people') z
             where public.my_role() = 'portal_admin' and public.can_see_audit_row(t) $q$) $$,
  'reach_audit_tables(): for the Portal Admin exactly the tables can_see_audit_row allows; empty for everyone else');
select is(
  (select array[p.prosecdef::text, p.provolatile::text, array_to_string(p.proconfig, ','),
                has_function_privilege('authenticated', p.oid, 'EXECUTE')::text, has_function_privilege('anon', p.oid, 'EXECUTE')::text]
   from pg_proc p where p.oid = 'private.reach_audit_tables()'::regprocedure),
  array['true', 's', 'search_path=public, pg_temp', 'true', 'false'],
  'reach_audit_tables(): definer, stable, search_path set; authenticated may run it (for a policy), anon may not');
select ok(
  (select not p.prosecdef and p.provolatile = 'i' and p.proconfig = array['search_path=public, pg_temp']
          and not has_function_privilege('anon', p.oid, 'EXECUTE') and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
   from pg_proc p where p.oid = 'audit.ignored_columns()'::regprocedure)
  and (select array_agg(z.c order by z.c) from (select table_name || '.' || column_name c from audit.ignored_columns()) z)
      = array['alerts.last_seen_at', 'client_reports.data', 'client_reports.data_at', 'client_reports.summary', 'client_reports.updated_at',
              'client_reports.updated_by',
              'sheet_files.busy_until', 'sheet_files.channel_id', 'sheet_files.channel_until', 'sheet_files.error', 'sheet_files.fails',
              'sheet_files.last_change_at', 'sheet_files.last_ok_at', 'sheet_files.next_look_at', 'sheet_files.prepare', 'sheet_files.run_id',
              'sheet_files.share_note', 'sheet_files.share_warning', 'sheet_files.shared', 'sheet_files.title', 'sheet_files.touched_at', 'sheet_files.updated_at',
              'sheet_tabs.content_hash', 'sheet_tabs.header', 'sheet_tabs.laid_out', 'sheet_tabs.lists_hash', 'sheet_tabs.notes',
              'sheet_tabs.preview', 'sheet_tabs.rows_total', 'sheet_tabs.saved_at', 'sheet_tabs.title', 'sheet_tabs.tried_at',
              'sheet_tabs.updated_at',
              'thread_participants.last_read_at']::text[],
  'audit.ignored_columns(): immutable, invoker, search_path set, owner only; alerts.last_seen_at, thread_participants.last_read_at a draft client report (P3-T09) and the looks at a Google Sheet (P5 sheets)');
create temp table t90_tp on commit drop as
select th.id thread_id from public.threads th where th.record_type = 'task' order by th.id limit 1;
insert into public.thread_participants (thread_id, person_id, role)
select thread_id, 'a0000000-0000-4000-8000-000000000010', 'watcher' from t90_tp on conflict do nothing;
create temp table t90_a0 on commit drop as select coalesce(max(id), 0) m from public.audit_log;
update public.thread_participants set last_read_at = now()
where thread_id = (select thread_id from t90_tp) and person_id = 'a0000000-0000-4000-8000-000000000010';
select is(
  (select count(*)::int from public.audit_log where id > (select m from t90_a0) and table_name = 'thread_participants'), 0,
  'an update of thread_participants that changes only last_read_at writes no audit row (P1-T09 security R2-L2)');
update public.thread_participants set muted = true, last_read_at = now() + interval '1 second'
where thread_id = (select thread_id from t90_tp) and person_id = 'a0000000-0000-4000-8000-000000000010';
select is(
  (select array_agg(action || ' ' || (after ->> 'muted') || ' ' || ((after ->> 'last_read_at') is not null)::text)
   from public.audit_log where id > (select m from t90_a0) and table_name = 'thread_participants'),
  array['update true true'],
  'an update that also changes muted is recorded in full (one row, last_read_at included)');

-- Round 2 (QA defects 1 and 2, coordinator decision D-1): audit_log_select as 02d restates it. The fixtures
-- above wrote remark-table rows (threads, thread_participants) and rows of the Portal Admin's tables
-- (departments, and the seed's settings and services).
-- (a) The same rows as P1-T04b's 05d text, for every user and every row: 05d's expression run as postgres
--     with the user's claims.
select is_empty(
  $$ select * from pg_temp.mismatch(
       'select array_agg(md5(id::text)::uuid order by id) from public.audit_log',
       'select array_agg(md5(id::text)::uuid order by id) from public.audit_log a
        where (public.is_top() or (public.my_role() = ''portal_admin'' and public.can_see_audit_row(a.table_name)))
          and (coalesce(a.table_name, '''') <> all (array[''threads'', ''thread_messages'', ''thread_participants'',
                                                          ''message_reactions'', ''attachments'', ''reviews''])
               or public.can_read_audit_content(a.id))') $$,
  'audit_log_select (02d round 2) shows each user exactly the rows of P1-T04b''s 05d text, the Business Head as the Founder since P2-T11');
select ok(
  cardinality(pg_temp.ids('a0000000-0000-4000-8000-000000000001',
    $q$ select array_agg(md5(id::text)::uuid) from public.audit_log where table_name in ('threads', 'thread_participants') $q$)) > 0
  and cardinality(pg_temp.ids('a0000000-0000-4000-8000-000000000014', 'select array_agg(md5(id::text)::uuid) from public.audit_log')) > 0,
  'and the comparison is not vacuous: the Founder reads remark-table rows, the Portal Admin reads rows of its tables');
-- (b) The Founder's pages walk the (at, id) index: with the 120 newest rows on calls (not a remark table),
--     the latest 50 and the next 50 by keyset make no content check, while a whole-table read makes one per
--     remark row it passes. Deterministic: calls, not time (pg_stat_xact_user_functions). And the plan
--     shape behind it, which does not depend on statistics: the planner estimates that the Founder's
--     policy passes about half the rows (05d's text: (select my_role()) = <role> terms at 0.5% each, under
--     1% in all, which made a LIMIT 50 walk look like a full scan; QA defect 1).
--     The planner's inputs are fixed first: by the time this file runs, earlier files' rolled-back inserts
--     have left audit_log with dead pages, and an auto-vacuum then sets a tuple density that makes the
--     table look a few hundred rows long, where a walk and a sort cost the same (seen once on kdb: 88
--     content checks on the keyset page). ANALYZE here gives the real row count, as production has it
--     (audit_log is append-only there, so its statistics follow its size). Planner statistics only.
insert into public.calls (kind, scheduled_at, brand_id)
select 'account_review', now(), 'b0000000-0000-4000-8000-000000000001' from generate_series(1, 120);
analyze public.audit_log;
create function pg_temp.fn_calls(p uuid, q text, f text) returns int language sql as $$
  select coalesce((pg_temp.calls(p, q) ->> f)::int, 0);
$$;
-- est(person, sql): the planner's row estimate for the statement, as that person (null: as postgres, no RLS).
create function pg_temp.est(p uuid, q text) returns numeric language plpgsql as $$
declare j jsonb;
begin
  if p is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
  execute 'explain (format json) ' || q into j;
  if p is not null then
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
  end if;
  return (j -> 0 -> 'Plan' ->> 'Plan Rows')::numeric;
end $$;
select is(
  array[pg_temp.fn_calls('a0000000-0000-4000-8000-000000000001',
          'select count(*) from (select id, at, table_name, action from public.audit_log order by at desc, id desc limit 50) x',
          'public.can_read_audit_content'),
        pg_temp.fn_calls('a0000000-0000-4000-8000-000000000001',
          'select count(*) from (select id from public.audit_log
             where (at, id) < (select at, id from public.audit_log order by at desc, id desc offset 49 limit 1)
             order by at desc, id desc limit 50) x',
          'public.can_read_audit_content'),
        least(pg_temp.fn_calls('a0000000-0000-4000-8000-000000000001', 'select count(*) from public.audit_log',
                               'public.can_read_audit_content'), 1),
        (pg_temp.est('a0000000-0000-4000-8000-000000000001', 'select id from public.audit_log')
         >= 0.25 * pg_temp.est(null, 'select id from public.audit_log'))::int],
  array[0, 0, 1, 1],
  'the Founder''s latest 50 and next 50 (keyset) make 0 content checks when those rows are not remark rows (an index walk); a whole read does check remark rows; the policy is estimated to pass at least a quarter of the rows (05d''s text: under 1%), whatever the statistics');
-- (c) The Portal Admin's branch is one set per statement: a whole-table read and its own tables' page call
--     neither can_see_audit_row nor can_read_audit_content, and read the caller at most 4 times.
select is_empty(
  $$ select q.what || ' ' || c.m::text
     from (values ('whole table', 'select count(*) from public.audit_log'),
                  ('own tables, latest 50', $q$ select count(*) from (select id from public.audit_log
                     where table_name in ('alert_rules', 'allowed_email_domains', 'business_units', 'departments', 'imports',
                                          'integration_connections', 'role_profiles', 'sectors', 'services', 'settings')
                     order by at desc, id desc limit 50) x $q$)) q (what, sql)
     cross join lateral (select pg_temp.calls('a0000000-0000-4000-8000-000000000014', q.sql) m) c
     where c.m ? 'public.can_see_audit_row' or c.m ? 'public.can_read_audit_content'
        or coalesce((c.m ->> 'public.current_person_id')::int, 0) > 4 $$,
  'the Portal Admin''s audit reads check its tables as one set: no per-row can_see_audit_row or content call, current_person_id at most 4 times');

-- =====================================================================================================
-- 8. Drift pins (P1-T04q round 2; security L-2 and I-2)
-- =====================================================================================================
-- L-2. private.readers_of and the *_holders invert the reach rules by hand, and readable_record_ids copies
-- the select policies of tasks, brands and projects. Sections 5 and 6 hold them equal on the fixtures, but
-- only for the branches the fixtures reach. So each copy and each rule it copies is pinned by the md5 of
-- its body, volatility, security and settings (carriage returns removed), and the three policies by the
-- md5 of their expression. If this fails, a rule or a copy changed: make the other side match (02d
-- section B and C; the private.reach_* sets; the policies), extend the 90_perf fixtures to the changed
-- branch, and then record the new md5 here.
select is_empty(
  $$ select v.f || ': md5 now ' || coalesce(h.h, 'missing') || ', pinned ' || v.h
     from (values
  -- the rules (department_ids, unit_ids, can_see_brand_row and reach_brands as P1-T07's 20261224203000_07_write_grants
  -- leaves them: no reach for the Portal Admin)
  ('auth_hooks.person_has_access(uuid)', 'ed7d3a4d74fab8cdb0b7292e08b9f214'),  -- P5-T01: India's day, whatever settings.timezone says
  ('private.today()', '2b8fe29272b5d474aa2c03e8531b7a16'),
  ('public.can_see_brand_row(uuid, uuid)', 'f515c8749b102414d6aca92212e7c67c'),
  ('public.can_see_page(text)', '41617912e3267650b1ceeb01ec825161'),
  ('public.can_see_project_row(uuid, uuid, uuid, uuid, uuid)', 'c89f25a9ba3d5a0486f274f963e6942c'),
  ('public.can_see_task_row(uuid, uuid, uuid, uuid, uuid, uuid)', '250065c7de61d22e8b6e3c6df2e39a1c'),
  ('public.can_see_thread_record(text, uuid, text)', '07ca5ec5ade3880457ebd85d5b934685'),
  ('public.current_person_id()', '8d85178b71e63f43963346d5c6250d15'),
  ('public.in_line_of(uuid)', '8ccc6c952590c533440683d50cd38761'),
  -- P3-T01 round 2: the Business Head reads integration_connection; no copy has a set form of that type
  ('private.can_read_record_content(text, uuid)', '6d43b42f8b6e829b756f8cc7cac362ce'),  -- P2-T11: a joiner sheet's files stay HR's; P5 cover: HR reads an access request it decides; no set-form copy has either
  ('private.delivery_brand(uuid)', 'b4dcbbd9b739e0b576f3dde4fc4afb33'),
  ('private.department_ids(boolean)', 'f8373f2900ee0faa9ab28f6e96f01b27'),
  ('private.in_project(uuid)', '7faa2b986660df007479dfd2a56700e6'),
  ('private.in_project_team(uuid)', 'e28b9a44ceb5b89d635631f5f7c05695'),
  ('private.me()', '86e862d6fdd892325b652eaebef89cf4'),
  ('private.reach_brands()', 'bf2062bba8dd647bf4ad134fc42368af'),
  ('private.reach_delivery_brands()', '6f601f724ef3a22dc026b660e320739b'),
  ('private.reach_checked_people()', 'c00f34a020b28a63f2a14cf84d351bda'),
  ('private.task_check_rule()', '9ce90e79abd71b20a0e3a76f2684ea2f'),
  ('private.reach_line_people()', '586d9a3e9d965529d3cc040c1c954775'),
  ('private.reach_project_teams()', 'c8b7e9aa67d067b7b799fbb384e4e462'),
  ('private.reach_projects()', '781eacf9d952aa87ff078ec3b81875ab'),
  ('private.reach_work_departments()', 'ae6ce885a2274a194b9b29891f3f8d26'),
  ('private.reach_work_units()', 'b942cc7be8e3e3e2ab49d6657b661237'),
  ('private.unit_ids(boolean)', '12eba6b4baafc81c910295c51157238f'),  -- Q-35: the units of the Operations Head's role; unit_holders has them too
  ('private.operations_unit_ids()', 'f5a1cecc5bc4684d4f482a569d5c9a5c'),
  ('private.works_for_clients(text)', 'e615d0ee01cbbc5a518a7471881ae4ee'),
  ('private.work_department_ids()', '9dc3b1c91b25bfb4ff8afa2a4bbc587a'),
  ('private.work_unit_ids()', '5621aef3f2edf4cfc4e56ff924bae17d'),
  ('threads.person_sees(uuid, text, uuid, text)', 'd27777545fb0b65b64ab7da27828302a'),
  -- the copies (02d; department_holders, unit_holders and brand_reach_holders as 02e re-mirrors them after
  -- P1-T07's 07_write_grants, round 3)
  ('private.brand_reach_holders(uuid)', 'b09d4ad9a6893433d7c84589d75ebe4d'),
  ('private.check_holders(uuid)', 'f7ee513e2622c31bbad72ea6389da327'),
  ('private.delivery_holders(uuid)', '291bda353824af878805d931e46aec39'),
  ('private.department_holders(uuid)', 'f8f637fd9e47ed29288f4716af224f92'),
  ('private.line_holders(uuid)', 'cd9e3035f5e0c081f5cc0ca2039b03c5'),
  ('private.project_holders(uuid, boolean)', 'b4f42e5f01964eddc9d4ef2b02437453'),
  ('private.readable_record_ids(text, uuid[])', '2cc54a5cefbd8132c436c24ef9394259'),
  ('private.readers_of(text, uuid, text)', 'd39d52fa7fe51234d03530880c3ec41d'),
  ('private.signed_in_people()', '5351ff1fadec2dd10583d429f30dac80'),
  ('private.unit_holders(uuid, public.app_role[])', '9ea2475bcc4e81125a088214cb3a4fb4'),
  ('private.work_department_holders(uuid)', '44e6c767d33937d924f37095eccd06a5'),
  ('private.work_unit_holders(uuid)', '2d7010c7dff458d5f157329d446485f4')
     ) v (f, h)
     left join lateral (
       select md5(replace(p.prosrc, E'\r', '') || '|' || p.provolatile::text || '|' || p.prosecdef::text || '|'
                  || coalesce(array_to_string(p.proconfig, ','), '')) h
       from pg_proc p where p.oid = to_regprocedure(v.f)) h on true
     where h.h is distinct from v.h
     union all
     select v.t || '_select: md5 now ' || coalesce(md5(p.qual), 'missing') || ', pinned ' || v.h
     from (values ('tasks', 'f8437aada525201af64aaeb86826bcce'), ('brands', 'f09720e74b9b116d35b8c87fdc46a72b'),
                  ('projects', '1d3ce34c5c2ef0007fc0506594898f57')) v (t, h)
     left join pg_policies p on p.schemaname = 'public' and p.tablename = v.t and p.policyname = v.t || '_select'
     where md5(p.qual) is distinct from v.h $$,
  'reach rules and their set-form copies unchanged (md5): on a change, update private.readers_of / the *_holders / readable_record_ids to match, then this pin');
-- I-2. private.visible_* are invoker: run as the owner (who bypasses RLS) they return every id. So they
-- may appear only in select policies, which run as the querying role: no definer function and no view
-- (views run as their owner) may call them, and none of the 23 child tables may force RLS (a definer
-- function reading a child table would then evaluate their policy as the owner). Allowed definer callers:
-- none.
select is_empty(
  $$ select 'definer function ' || p.oid::regprocedure::text from pg_proc p
     where p.prosecdef and p.prosrc ~ 'private\.visible_(?!text)'
       and p.oid::regprocedure::text <> all ('{}'::text[])
     union all
     select 'view ' || v.schemaname || '.' || v.viewname from pg_views v
     where v.definition ~ 'private\.visible_(?!text)'
     union all
     select 'forced RLS ' || c.relname from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relforcerowsecurity
       and c.relname in (select tablename from pg_policies where schemaname = 'public' and qual ~ 'private\.visible_') $$,
  'private.visible_* are called by no definer function and no view, and no table whose policy uses them forces RLS');

-- =====================================================================================================
-- 9. The tables that grow (P5 speed)
-- =====================================================================================================
-- A call that takes a column of the row stands in a policy as "( SELECT fn(<table>.<column> ...". It is asked for every row the
-- filters leave, and most filters come after the policy. So it may stand only behind a branch that a set decides, for the
-- rows no set can say. A new table that starts with one fails here: write it as docs/04 section 4 says, or name it with the reason.
create temp table by_row on commit drop as
select p.tablename::text as t, regexp_instr(p.qual, '\( SELECT [a-z_.]+\([^()]*(\([^()]*\))?[^()]*\m' || p.tablename || '\.') as call_at,
       regexp_instr(p.qual, '( IN \( SELECT private\.|EXISTS \( SELECT 1|SELECT my_role\(\)|SELECT is_top\(\))') as set_at
from pg_policies p where p.schemaname = 'public' and p.cmd = 'SELECT';
select is(
  (select array_agg(b.t order by b.t) from by_row b where b.call_at > 0 and (b.set_at = 0 or b.set_at > b.call_at)),
  array['attachments',       -- the record is of any kind; read by record or by path, a few at a time
        'handovers',         -- one row for each person who leaves
        'reviews',           -- the record is of any kind; read by record
        'saved_views'],      -- a few for each person; asked only for the shared ones of other people
  'read policies that start with a function per row: only the tables named here, each for its reason');
select is(
  (select array_agg(b.t order by b.t) from by_row b where b.call_at > 0 and b.set_at > 0 and b.set_at < b.call_at),
  '{alerts,audit_log,threads}'::text[],
  'and those that end with one, for the rows no set can say: alerts (a place above the owner), audit_log (remark rows), threads (a kind without a line)');

-- A set is worked out from what stood there when the statement began. If it read the policy's own table, a new row would not
-- find itself, and insert .. returning would be refused (as in 02_policy_shape, for functions of the row's id).
select is_empty(
  $$ select p.tablename || ': ' || f.proname from pg_policies p
     join pg_proc f on f.pronamespace = 'private'::regnamespace and (f.proname like 'reach\_%' or f.proname like 'visible\_%') and p.qual ~ ('private\.' || f.proname || '\(')
     where p.schemaname = 'public' and p.cmd = 'SELECT' and f.prosrc ~ ('public\.' || p.tablename || '\M') $$,
  'no set in a read policy reads the table of that policy (insert .. returning works)');

-- The calls of a read, with some rows and with 1,200 more of each. A set may be worked out in one plan and not needed in another,
-- which moves the number by some hundred; a function per row, with what it calls, adds several for each of the 1,200.
create function pg_temp.all_calls(p uuid, q text) returns bigint language sql as $$
  select coalesce(sum(c.value::bigint), 0)::bigint from jsonb_each_text(pg_temp.calls(p, q)) c $$;
create function pg_temp.grow(p_from int, p_to int) returns void language plpgsql as $$
declare v_brand uuid := md5('t90-brand-1')::uuid; f uuid := 'a0000000-0000-4000-8000-000000000001'; v_dept uuid := (select id from public.departments where code = 'management');
begin
  set local session_replication_role = replica;
  insert into public.social_accounts (id, brand_id, platform, handle) select md5('t90-sa' || g)::uuid, v_brand, 'instagram', 't90' || g from generate_series(p_from, p_to) g;
  insert into public.studio_items (id, brand_id, type, title, owner_id, due_on) select md5('t90-si' || g)::uuid, v_brand, 'video', 'T90', f, '2026-01-01' from generate_series(p_from, p_to) g;
  insert into public.content_items (id, brand_id, format, title, planned_publish_at, owner_id, studio_item_id)
  select md5('t90-ci' || g)::uuid, v_brand, 'post', 'T90', now(), f, md5('t90-si' || g)::uuid from generate_series(p_from, p_to) g;
  insert into public.handoffs (id, from_department_id, to_department_id, requested_by, due_on) select md5('t90-h' || g)::uuid, v_dept, v_dept, f, '2026-01-01' from generate_series(p_from, p_to) g;
  insert into public.blockers (id, task_id, raised_by) select md5('t90-bl' || g)::uuid, md5('t90-task-' || g)::uuid, f from generate_series(p_from, p_to) g;
  insert into public.daily_updates (id, person_id, work_date) select md5('t90-du' || g)::uuid, f, date '2020-01-01' + g from generate_series(p_from, p_to) g;
  insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id) select md5('t90-me' || g)::uuid, 'internal', 'T90', now(), now(), f from generate_series(p_from, p_to) g;
  insert into public.meeting_participants (id, meeting_id, person_id) select md5('t90-mp' || g)::uuid, md5('t90-me' || g)::uuid, f from generate_series(p_from, p_to) g;
  insert into public.candidates (id, requisition_id, name) select md5('t90-ca' || g)::uuid, md5('t90-rq')::uuid, 'T90' from generate_series(p_from, p_to) g;
  insert into public.threads (id, record_type, record_id, page_key, record_label, last_message_at)
  select md5('t90-th' || g)::uuid, k.t, case k.t when 'task' then md5('t90-task-' || g)::uuid when 'brand' then v_brand else md5('t90-' || k.p || g)::uuid end, 'tasks', 'T90', now()
  from generate_series(p_from, p_to) g join (values (0, 'task', ''), (1, 'brand', ''), (2, 'content_item', 'ci'), (3, 'studio_item', 'si'), (4, 'meeting', 'me'), (5, 'daily_update', 'du')) k(n, t, p) on k.n = g % 6;
  insert into public.thread_messages (id, thread_id, author_id, body) select md5('t90-m' || g)::uuid, md5('t90-th' || g)::uuid, f, 'T90' from generate_series(p_from, p_to) g;
  insert into public.thread_participants (thread_id, person_id, role) select md5('t90-th' || g)::uuid, f, 'raiser' from generate_series(p_from, p_to) g;
  insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path, escalation_level)
  select md5('t90-a' || g)::uuid, 'task_overdue', 't90:' || g, k.t, case k.t when 'task' then md5('t90-task-' || g)::uuid else md5('t90-' || k.p || g)::uuid end, f, 'low', 'T90', 'T90', '/', g % 4
  from generate_series(p_from, p_to) g join (values (0, 'task', ''), (1, 'thread', 'th'), (2, 'blocker', 'bl'), (3, 'handoff', 'h'), (4, 'studio_item', 'si')) k(n, t, p) on k.n = g % 5;
  set local session_replication_role = origin;
end $$;
insert into public.requisitions (id, department_id, role_title) select md5('t90-rq')::uuid, d.id, 'T90' from public.departments d where d.code = 'management';
do $$ begin perform pg_temp.grow(1, 12); end $$;
create temp table reads_of (what text primary key, q text) on commit drop;
insert into reads_of
select t, format('select count(*) from public.%I', t)
from unnest('{threads,thread_messages,thread_participants,alerts,content_items,studio_items,social_accounts,handoffs,blockers,daily_updates,meetings,meeting_participants,candidates}'::text[]) t
union all values ('the updates board', 'select count(*) from public.daily_update_board(current_date - 6, current_date)'),
                 ('the contract lines', 'select count(*) from public.contract_services_public'),
                 ('the inbox', 'select count(*) from (select id from public.threads order by last_message_at desc nulls last limit 300) x');
create temp table cost9 on commit drop as
select u.n, u.who, u.id, r.what, r.q, pg_temp.all_calls(u.id, r.q) as calls from pg_temp.users u cross join reads_of r where u.n <= 14;
do $$ begin perform pg_temp.grow(13, 1212); end $$;
select is_empty(
  $$ select x.who || ', ' || x.what || ': ' || x.calls || ' -> ' || x.now
     from (select c.*, pg_temp.all_calls(c.id, c.q) as now from cost9 c) x where x.now > x.calls + 1200 order by x.n $$,
  'the calls of a read do not grow with 1,200 more rows in each table that grows, for all 14 users');
select ok((select max(c.calls) < 3000 from cost9 c), 'and they are few: no read of these makes 3,000 calls');
create function pg_temp.plan_of(q text) returns text language plpgsql as $$
declare v text := ''; l text;
begin
  for l in execute 'explain (costs off) ' || q loop v := v || l || E'\n'; end loop;
  return v;
end $$;
set local enable_seqscan = off;
set local enable_sort = off;
select matches(pg_temp.plan_of('select id from public.threads order by last_message_at desc nulls last limit 300'), 'threads_last_message_idx',
  'the inbox order (the newest first, remarks without a message last) can walk the index threads_last_message_idx');
set local enable_seqscan = on;
set local enable_sort = on;

select * from finish();
rollback;

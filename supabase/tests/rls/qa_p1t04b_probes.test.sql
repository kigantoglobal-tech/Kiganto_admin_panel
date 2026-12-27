-- QA probes for P1-T04b (column write guards, 05c; audit_log row awareness, 05d), written by the qa-tester.
-- Section 1 pins a column matrix: for 13 guarded tables and the people self rows, every column changed alone
-- by each of the 14 seeded users (codes: + changed, 0 no row, G guard 42501, P policy 42501, C a constraint
-- after the guards, D the column is not readable by the role; D is the probe reading a hidden column).
-- Section 2: the four RPCs, mixed statements, task inserts, 05d parity with 02c, service_role audit inserts.
-- Section 3: the defects D-1 and D-2 (todo removed in P1-T04b round 3, now fixed; D-3 moved to P1-T13).
-- Fixtures are fictional, inserted as postgres in this rolled-back transaction.
begin;
select plan(36);
-- ---- sign-in (the harness of 24_security_r2 and 25_workflow_integrity) ---------------------------------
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
  (13, 'fin', 'a0000000-0000-4000-8000-000000000013'), (14, 'admin', 'a0000000-0000-4000-8000-000000000014');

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
    raise exception using errcode = 'XT003', message = n::text;  -- always undo the statement
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

create function pg_temp.keep_as(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := n::text;
  exception when others then
    res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

create function pg_temp.val_as(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then
    res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- The message of the refusal (to show which layer refused).
create function pg_temp.msg_as(p uuid, q text) returns text language plpgsql as $$
declare
  res text := 'no error';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    raise exception using errcode = 'XT003', message = 'no error';
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- kept(k, v): a kept write's answer, read by the next statement (a scalar subquery in the same
-- statement as the write may be evaluated before it).
create temp table kept (k text primary key, v text) on commit drop;

create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(u.id, q), ' | ' order by u.n) from pg_temp.users u;
$$;

create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;
create function pg_temp.dept(c text) returns uuid language sql as $$ select id from public.departments where code = c $$;
-- try(p, q): '+' one or more rows changed, '0' no row, 'G' guard 42501, 'P' policy check 42501,
-- 'C' a constraint after the guards (23xxx), else the sqlstate
create function pg_temp.try(p uuid, q text) returns text language plpgsql as $$
declare n bigint; res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    raise exception using errcode = 'XT003', message = n::text;
  exception
    when sqlstate 'XT003' then res := case when sqlerrm = '0' then '0' else '+' end;
    when others then
      res := case when sqlstate = '42501' and sqlerrm like '%row-level security%' then 'P'
                  when sqlstate = '42501' and sqlerrm like 'permission denied%' then 'D'
                  when sqlstate = '42501' then 'G'
                  when sqlstate like '23%' then 'C'
                  else sqlstate end;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- the new value for a column (different from the stored one)
create function pg_temp.newval(t text, c text, alt uuid) returns text language sql as $$
  select case
    when a.atttypid in ('text'::regtype, 'citext'::regtype, 'varchar'::regtype) then format('coalesce(%I::text, '''') || ''q''', c)
    when a.atttypid in ('int'::regtype, 'bigint'::regtype, 'smallint'::regtype, 'numeric'::regtype) then format('coalesce(%I, 0) + 1', c)
    when a.atttypid = 'text[]'::regtype then format('coalesce(%I, ''{}'') || ''qa''::text', c)
    when a.atttypid = 'boolean'::regtype then format('not coalesce(%I, false)', c)
    when a.atttypid = 'date'::regtype then format('coalesce(%I, work.local_date(now())) + 1', c)
    when a.atttypid = 'timestamptz'::regtype then format('coalesce(%I, now()) - interval ''3 days''', c)
    when a.atttypid = 'jsonb'::regtype then '''{"qa": 1}''::jsonb'
    when a.atttypid = 'uuid[]'::regtype then format('array[%L]::uuid[]', alt)
    when a.atttypid = 'uuid'::regtype then format('case when %I is distinct from %L::uuid then %L::uuid else ''a0000000-0000-4000-8000-000000000010''::uuid end', c, alt, alt)
    when t2.typtype = 'e' then format('(select e.enumlabel::%s from pg_enum e where e.enumtypid = %s and e.enumlabel is distinct from %I::text order by e.enumsortorder desc limit 1)', a.atttypid::regtype, a.atttypid::int, c)
    else null end
  from pg_attribute a join pg_type t2 on t2.oid = a.atttypid
  where a.attrelid = ('public.' || t)::regclass and a.attname = c;
$$;
-- colmatrix(table, id, alt person uuid): per user, one code per column
create function pg_temp.colmatrix(t text, rid uuid, alt uuid default 'a0000000-0000-4000-8000-000000000009') returns setof text language plpgsql as $$
declare u record; c record; line text; hdr text := '';
begin
  for c in select a.attname::text as col from pg_attribute a where a.attrelid = ('public.' || t)::regclass and a.attnum > 0 and not a.attisdropped
           and a.attname not in ('id', 'created_at', 'created_by', 'updated_at', 'updated_by') and a.attgenerated = '' order by a.attnum loop
    hdr := hdr || ' ' || c.col;
  end loop;
  return next t || ':' || hdr;
  for u in select * from pg_temp.users order by n loop
    line := rpad(u.who, 8);
    for c in select a.attname::text as col from pg_attribute a where a.attrelid = ('public.' || t)::regclass and a.attnum > 0 and not a.attisdropped
             and a.attname not in ('id', 'created_at', 'created_by', 'updated_at', 'updated_by') and a.attgenerated = '' order by a.attnum loop
      line := line || ' ' || coalesce(pg_temp.try(u.id, format('update public.%I set %I = %s where id = %L', t, c.col, pg_temp.newval(t, c.col, alt), rid)), '?');
    end loop;
    return next line;
  end loop;
end $$;
create function pg_temp.selfmatrix() returns setof text language plpgsql as $$
declare u record; c record; line text; hdr text := '';
begin
  for c in select a.attname::text as col from pg_attribute a where a.attrelid = 'public.people'::regclass and a.attnum > 0 and not a.attisdropped
           and a.attname not in ('id', 'created_at', 'created_by', 'updated_at', 'updated_by') order by a.attnum loop
    hdr := hdr || ' ' || c.col;
  end loop;
  return next 'self:' || hdr;
  for u in select * from pg_temp.users order by n loop
    line := rpad(u.who, 8);
    for c in select a.attname::text as col from pg_attribute a where a.attrelid = 'public.people'::regclass and a.attnum > 0 and not a.attisdropped
             and a.attname not in ('id', 'created_at', 'created_by', 'updated_at', 'updated_by') order by a.attnum loop
      line := line || ' ' || coalesce(pg_temp.try(u.id, format('update public.people set %I = %s where id = %L', c.col,
          case when c.col = 'working_days' then '''{1,2,3}''::int[]' when c.col = 'auth_user_id' then 'gen_random_uuid()' else pg_temp.newval('people', c.col, 'a0000000-0000-4000-8000-000000000003') end, u.id)), '?');
    end loop;
    return next line;
  end loop;
end $$;
create function pg_temp.ins(p uuid, asg uuid, st text) returns text language sql as $$
  select pg_temp.run_as(p, format($q$ insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at, status)
     select 'QA-%s-%s', 'x', d.id, d.unit_id, public.current_person_id(), %L, now() + interval '2 days', %L from public.departments d where d.code = 'social_media' $q$,
     left(p::text, 2) || right(p::text, 2), st, asg, st));
$$;
create function pg_temp.svc(q text) returns text language plpgsql as $$
declare res text := 'ok';
begin
  execute 'set local role service_role';
  begin execute q; exception when others then res := sqlstate; end;
  execute 'reset role';
  return res;
end $$;
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, auth_user_id)
select v.id::uuid, v.email, v.name, v.role::public.app_role, d.unit_id, d.id, v.mgr::uuid, 'active', v.id::uuid
from (values
  ('a0000000-0000-4000-8000-000000000016', 'qa.am2@kigantoglobal.test', 'QA Second AM', 'account_manager', 'account_management', 'a0000000-0000-4000-8000-000000000005')
) v(id, email, name, role, dept, mgr) join public.departments d on d.code = v.dept;
insert into public.contracts (id, brand_id, pricing_model, status, start_on, monthly_fee) values
  ('9e000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'retainer', 'draft', current_date, 5000000);
insert into public.proposals (id, opportunity_id, version, status, prepared_by, value, monthly_value, term_months) values
  ('9e000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000006', 1, 'in_review', 'a0000000-0000-4000-8000-000000000009', 18000000, 1500000, 12);
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path)
select '9e000000-0000-4000-8000-000000000003', r.code, 'qa:task:K1', 'task', '9e000000-0000-4000-8000-0000000000ff',
       'a0000000-0000-4000-8000-000000000010', 'medium', 'Fixture', 'Fixture alert (fictional)', '/tasks'
from public.alert_rules r where r.code = 'task_overdue';
insert into public.imports (id, sheet, file_name, created_by) values ('9e000000-0000-4000-8000-000000000004', 'brands', 'b.csv', 'a0000000-0000-4000-8000-000000000014');
insert into public.setup_requests (id, person_id, kind, scope_id, approver_id) values
  ('9e000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000010', 'brand_member', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000008');
insert into public.requisitions (id, department_id, role_title, requested_by) values
  ('9e000000-0000-4000-8000-000000000006', pg_temp.dept('social_media'), 'Content writer', 'a0000000-0000-4000-8000-000000000009');
insert into public.candidates (id, requisition_id, name, email) values
  ('9e000000-0000-4000-8000-000000000007', '9e000000-0000-4000-8000-000000000006', 'Candidate One', 'cand.one@kigantoglobal.test');
insert into public.saved_views (id, person_id, page_key, name, filters) values
  ('9e000000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000009', 'tasks', 'TL view', '{}'),
  ('9e000000-0000-4000-8000-000000000018', 'a0000000-0000-4000-8000-000000000010', 'tasks', 'Emp view', '{}');
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, brand_id) values
  ('9e000000-0000-4000-8000-000000000009', 'client_call', 'Demo foods monthly', now() + interval '1 day', now() + interval '1 day 1 hour',
   'a0000000-0000-4000-8000-000000000008', 'b0000000-0000-4000-8000-000000000001');
insert into public.decisions (id, title, owner_id, decider_id, required_by, brand_id) values
  ('9e000000-0000-4000-8000-000000000010', 'Pause b1 Google ads?', 'a0000000-0000-4000-8000-000000000008',
   'a0000000-0000-4000-8000-000000000001', current_date + 5, 'b0000000-0000-4000-8000-000000000001');
insert into public.budget_plans (id, brand_id, month, total, splits) values
  ('9e000000-0000-4000-8000-000000000011', 'b0000000-0000-4000-8000-000000000002', '2027-01-01', 20000000, '[{"channel": "Meta", "share_pct": 70, "reason": "Fixture"}, {"channel": "Google", "share_pct": 30, "reason": "Fixture"}]');
insert into public.social_accounts (id, brand_id, platform, handle) values
  ('9e000000-0000-4000-8000-000000000012', 'b0000000-0000-4000-8000-000000000001', 'instagram', 'qa_demo_foods');
insert into public.content_items (id, brand_id, social_account_id, format, title, planned_publish_at, owner_id) values
  ('9e000000-0000-4000-8000-000000000013', 'b0000000-0000-4000-8000-000000000001', '9e000000-0000-4000-8000-000000000012',
   'reel', 'Soup of the week', now() + interval '2 days', 'a0000000-0000-4000-8000-000000000010');
insert into public.sectors (id, code, name) values ('9e000000-0000-4000-8000-0000000000a1', 'qa_food', 'QA food');
insert into public.creators (id, name, handle, platform, sector_id) values
  ('9e000000-0000-4000-8000-000000000014', 'Creator One', 'qa_creator_one', 'instagram', '9e000000-0000-4000-8000-0000000000a1');
insert into public.influencer_campaigns (id, brand_id, name) values
  ('9e000000-0000-4000-8000-000000000015', 'b0000000-0000-4000-8000-000000000001', 'Winter creators');
insert into public.campaign_creators (id, campaign_id, creator_id) values
  ('9e000000-0000-4000-8000-000000000016', '9e000000-0000-4000-8000-000000000015', '9e000000-0000-4000-8000-000000000014');
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, auth_user_id)
select v.id::uuid, v.email, v.name, v.role::public.app_role, d.unit_id, d.id, v.mgr::uuid, 'active', v.id::uuid
from (values
  ('a0000000-0000-4000-8000-000000000015', 'second.lead@kigantoglobal.test', 'Second Lead', 'team_lead', 'performance_ads',
   'a0000000-0000-4000-8000-000000000003'),
  ('a0000000-0000-4000-8000-000000000018', 'second.am18@kigantoglobal.test', 'Second Manager', 'account_manager', 'account_management',
   'a0000000-0000-4000-8000-000000000005'),
  ('a0000000-0000-4000-8000-000000000017', 'second.employee@kigantoglobal.test', 'Second Employee', 'employee', 'social_media',
   'a0000000-0000-4000-8000-000000000009')
) v(id, email, name, role, dept, mgr) join public.departments d on d.code = v.dept;
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000015' where code = 'performance_ads';

insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at, status,
                          reviewed_at, approved_at, first_pass, closed_at)
select v.id::uuid, v.k, v.t, d.id, d.unit_id, v.ab::uuid, v.asg::uuid, v.rv::uuid, now() + interval '3 days',
       v.st::public.task_status, v.rev::timestamptz, v.apr::timestamptz, v.fp, v.cl::timestamptz
from (values
  ('27e10000-0000-4000-8000-000000000001', 'W27-K1', 'Employee task', 'social_media', 'a0000000-0000-4000-8000-000000000009',
   'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'in_progress', null, null, null, null),
  ('27e10000-0000-4000-8000-000000000002', 'W27-K2', 'TL own task', 'social_media', 'a0000000-0000-4000-8000-000000000003',
   'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000003', 'in_progress', null, null, null, null),
  ('27e10000-0000-4000-8000-000000000003', 'W27-K3', 'Approved task', 'social_media', 'a0000000-0000-4000-8000-000000000009',
   'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'approved',
   '2026-12-21 10:00+05:30', '2026-12-21 10:00+05:30', true, null),
  ('27e10000-0000-4000-8000-000000000004', 'W27-K4', 'Closed task', 'social_media', 'a0000000-0000-4000-8000-000000000009',
   'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'closed',
   '2026-12-20 10:00+05:30', '2026-12-20 10:00+05:30', true, '2026-12-21 10:00+05:30'),
  ('27e10000-0000-4000-8000-000000000005', 'W27-K5', 'Submitted task', 'social_media', 'a0000000-0000-4000-8000-000000000009',
   'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'submitted', null, null, null, null),
  ('27e10000-0000-4000-8000-000000000006', 'W27-K6', 'Resubmitted task', 'social_media', 'a0000000-0000-4000-8000-000000000009',
   'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'submitted',
   '2026-12-19 10:00+05:30', null, null, null),
  ('27e10000-0000-4000-8000-000000000007', 'W27-K7', 'Finance task', 'finance', 'a0000000-0000-4000-8000-000000000002',
   'a0000000-0000-4000-8000-000000000013', 'a0000000-0000-4000-8000-000000000002', 'in_progress', null, null, null, null)
) v(id, k, t, dept, ab, asg, rv, st, rev, apr, fp, cl) join public.departments d on d.code = v.dept;
select is(array_to_string(array[
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000009', $q$ insert into public.threads (id, record_type, record_id, page_key, type)
    values ('09000000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction') $q$),
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (id, thread_id, author_id, body)
    values ('09100000-0000-4000-8000-000000000001', '09000000-0000-4000-8000-000000000001', public.current_person_id(), 'Please add captions to all three posts') $q$),
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000010', $q$ insert into public.thread_messages (id, thread_id, author_id, body)
    values ('09100000-0000-4000-8000-000000000002', '09000000-0000-4000-8000-000000000001', public.current_person_id(), 'On it, by noon') $q$),
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000010', $q$ insert into public.threads (id, record_type, record_id, page_key, type)
    values ('09000000-0000-4000-8000-000000000002', 'brand', 'b0000000-0000-4000-8000-000000000002', 'brand:test-threads', 'note') $q$),
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000010', $q$ insert into public.thread_messages (id, thread_id, author_id, body)
    values ('09100000-0000-4000-8000-000000000003', '09000000-0000-4000-8000-000000000002', public.current_person_id(), 'Logo files are in the shared drive') $q$),
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000002', $q$ insert into public.threads (id, record_type, record_id, page_key, type)
    values ('09000000-0000-4000-8000-000000000003', 'page', null, 'people', 'instruction') $q$),
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000002', $q$ insert into public.thread_messages (id, thread_id, author_id, body)
    values ('09100000-0000-4000-8000-000000000004', '09000000-0000-4000-8000-000000000003', public.current_person_id(), 'Please refresh the org chart') $q$),
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000011', $q$ insert into public.threads (id, record_type, record_id, page_key, type, assignee_id)
    values ('09000000-0000-4000-8000-000000000004', 'person', 'a0000000-0000-4000-8000-000000000010', 'people', 'feedback',
            'a0000000-0000-4000-8000-000000000011') $q$),
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000011', $q$ insert into public.thread_messages (id, thread_id, author_id, body)
    values ('09100000-0000-4000-8000-000000000005', '09000000-0000-4000-8000-000000000004', public.current_person_id(), 'Probation review notes, please add yours') $q$),
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000010', $q$ insert into public.message_reactions (message_id, person_id, emoji)
    values ('09100000-0000-4000-8000-000000000001', public.current_person_id(), 'ack') $q$),
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000009', $q$ insert into public.message_reactions (message_id, person_id, emoji)
    values ('09100000-0000-4000-8000-000000000003', public.current_person_id(), 'eyes') $q$)
], ','), '1,1,1,1,1,1,1,1,1,1,1', 'QA fixtures: 4 remarks, 5 messages and 2 reactions written through the API (threads/03_policies)');

insert into public.hr_requests (id, person_id, summary, status) values ('9e100000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'Fictional query', 'open');
insert into public.reviews (id, record_type, record_id, reviewer_id, decision, note) values
  ('9e100000-0000-4000-8000-000000000002', 'hr_request', '9e100000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000011', 'approved', 'QA-HR-NOTE'),
  ('9e100000-0000-4000-8000-000000000003', 'task', 'd0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'approved', 'QA task note');
insert into public.attachments (id, record_type, record_id, storage_path, name) values
  ('9e100000-0000-4000-8000-000000000004', 'person', 'a0000000-0000-4000-8000-000000000010', 'person/q.pdf', 'QA-offer.pdf'),
  ('9e100000-0000-4000-8000-000000000005', 'task', 'd0000000-0000-4000-8000-000000000001', 'task/q.pdf', 'qa-brief.pdf');
create function pg_temp.vis(p uuid, remark boolean) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
execute 'set local role authenticated';
select count(*) || ':' || md5(coalesce(string_agg(id::text, ',' order by id), '')) into r from public.audit_log
   where (coalesce(table_name, '') = any (array['threads','thread_messages','thread_participants','message_reactions','attachments','reviews'])) = remark;
execute 'reset role';
perform set_config('request.jwt.claims', '', true);
return r;
end $$;
create function pg_temp.parity(p uuid) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
execute 'set local role authenticated';
select count(*) filter (where public.can_read_audit_content(a.id) is distinct from (a.id in (select id from public.audit_log))) || ' mism, '
         || count(*) filter (where public.can_read_audit_content(a.id)) || ' true'
    into r from pg_temp.allaud a;
execute 'reset role';
perform set_config('request.jwt.claims', '', true);
return r;
end $$;
create temp table allaud as select id, table_name, record_id from public.audit_log;
grant select on allaud to authenticated;
create temp table now05d as select u.n, u.who, pg_temp.vis(u.id, false) nonrem, pg_temp.vis(u.id, true) rem, pg_temp.parity(u.id) par from pg_temp.users u;
grant execute on function public.can_see_thread_audit_row(text, uuid, jsonb, jsonb) to authenticated;
alter policy audit_log_select on public.audit_log
  using (((select public.my_role()) = 'founder' or ((select public.my_role()) = 'portal_admin' and (select public.can_see_audit_row(table_name))))
    and (coalesce(table_name, '') <> all (array['threads', 'thread_messages', 'thread_participants', 'message_reactions', 'attachments'])
         or (select public.can_see_thread_audit_row(table_name, record_id, before, after))));
create temp table then07c as select u.n, u.who, pg_temp.vis(u.id, false) nonrem, pg_temp.vis(u.id, true) rem from pg_temp.users u;
alter policy audit_log_select on public.audit_log
  using ((select public.my_role()) = 'founder' or ((select public.my_role()) = 'portal_admin' and (select public.can_see_audit_row(table_name))));
create temp table then02c as select u.n, u.who, pg_temp.vis(u.id, false) nonrem, pg_temp.vis(u.id, true) rem from pg_temp.users u;
-- the policy back to 05d's (aud builds the 07c and 02c baselines)
alter policy audit_log_select on public.audit_log
  using (((select public.my_role()) = 'founder'
          or ((select public.my_role()) = 'portal_admin' and (select public.can_see_audit_row(table_name))))
         and (coalesce(table_name, '') <> all (array['threads', 'thread_messages', 'thread_participants',
                                                     'message_reactions', 'attachments', 'reviews'])
              or (select public.can_read_audit_content(id))));

revoke execute on function public.can_see_thread_audit_row(text, uuid, jsonb, jsonb) from authenticated;

alter table pg_temp.allaud add column f_reads boolean;
update pg_temp.allaud a set f_reads = pg_temp.val_as('a0000000-0000-4000-8000-000000000001', format('select count(*)::text from public.audit_log where id = %s', a.id)) = '1';

-- P2-T01: amber and red need a reason (health: C), and health_since is the system's: a signed-in writer's value is replaced, not refused.
-- P2-T10: no signed-in person changes a slug (a brand keeps its address): G for its writers.
select is(array_to_string(array(select pg_temp.colmatrix('brands', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000016')), ';'),
  'brands: slug name legal_name kind status health health_reason health_updated_at sector_id industry city website gstin account_manager_id client_since drive_folder_url review_cadence_months next_review_on opportunity_id crm_account_id notes health_since;founder  G + + + + C + G C + + + + + + + + G C + + +;bh       G + + + + C + G C + + + + + + + + G C + + +;dmh      0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;oh       0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;hos      G + + + + C + G C + + + + + + + + G C + + +;exec     0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;ops      0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;am       G + + G + C + G C + + + + G + + + G G G + G;tl       0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;emp      0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;hr       0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;talent   0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;fin      G G + G G G G G G G G G + G G G G G G G G G;admin    0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0',
  'QA column matrix brands: every column, every seeded user (+ changed, 0 no row, G guard 42501, P policy 42501, C constraint after the guards, D column not readable)');
select is(array_to_string(array(select pg_temp.colmatrix('contracts', '9e000000-0000-4000-8000-000000000001')), ';'),
  'contracts: brand_id opportunity_id number pricing_model status start_on end_on term_months monthly_fee one_time_fee performance_terms gst_rate payment_terms_days renewal_on signed_on signed_deed_url approved_by below_billing_rule imported_on status_on status_reason paused_on end_decided_at end_reason ended_at;founder  P C + + + + + + D D + + + G + + G G G G G G G G G;bh       P C + + + + + + D D + + + G + + G G G G G G G G G;dmh      0 0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;oh       0 0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;hos      P C + + + + + + D D + G G G + + G G G G G G G G G;exec     0 0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;ops      0 0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;am       0 0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;tl       0 0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;emp      0 0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;hr       0 0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;talent   0 0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;fin      G G + G G G G G D D G + + G G G G G G G G G G G G;admin    0 0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0',
  'QA column matrix contracts (P2-T02: renewal_on and below_billing_rule are computed): every column, every seeded user (+ changed, 0 no row, G guard 42501, P policy 42501, C constraint after the guards, D column not readable) (P2-T11: the Founder and the Business Head too)');
select is(array_to_string(array(select pg_temp.colmatrix('proposals', '9e000000-0000-4000-8000-000000000002')), ';'),
  'proposals: opportunity_id version status brief_sent_at prepared_by approver_id approved_at value monthly_value term_months file_url sent_at valid_until decision_due_on follow_up_due_on last_follow_up_at services below_billing_rule;founder  P0001 G + + G G G D D + + G + + + G P0001 D;bh       P0001 G + + G G G D D + + G + + + G P0001 D;dmh      0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 D;oh       0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 D;hos      P0001 G + + G G G D D + + G + + + G P0001 D;exec     P0001 G + + G G G D D + + G + + + G P0001 D;ops      P0001 G + + G G G D D + + G + + + G P0001 D;am       P0001 G + + G G G D D + + G + + + G P0001 D;tl       0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 D;emp      0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 D;hr       0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 D;talent   0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 D;fin      0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 D;admin    0 0 0 0 0 0 0 D D 0 0 0 0 0 0 0 0 D',
  'QA column matrix proposals (P2-T02: services are codes from the list; a proposal keeps its deal, P0001; version, sent_at, the last follow-up and the approval are the system''s): every column, every seeded user (+ changed, 0 no row, G guard 42501, P policy 42501, C constraint after the guards, D column not readable) (P2-T11: the Founder)');
select is(array_to_string(array(select pg_temp.colmatrix('departments', pg_temp.dept('social_media'), 'a0000000-0000-4000-8000-000000000015')), ';'),
  'departments: unit_id code name lead_person_id daily_update_fields active;founder  C + + + + +;bh       C + + + + +;dmh      0 0 0 0 0 0;oh       0 0 0 0 0 0;hos      0 0 0 0 0 0;exec     0 0 0 0 0 0;ops      0 0 0 0 0 0;am       0 0 0 0 0 0;tl       G G G G + G;emp      0 0 0 0 0 0;hr       C + + G + +;talent   0 0 0 0 0 0;fin      0 0 0 0 0 0;admin    C + + G + +',
  'QA column matrix departments: every column, every seeded user (+ changed, 0 no row, G guard 42501, P policy 42501, C constraint after the guards, D column not readable)');
select is(array_to_string(array(select pg_temp.colmatrix('imports', '9e000000-0000-4000-8000-000000000004')), ';'),
  'imports: sheet file_name status rows_total rows_ok rows_error errors applied_at file_sha256;founder  0 0 0 0 0 0 0 0 D;bh       0 0 0 0 0 0 0 0 D;dmh      0 0 0 0 0 0 0 0 D;oh       0 0 0 0 0 0 0 0 D;hos      0 0 0 0 0 0 0 0 D;exec     0 0 0 0 0 0 0 0 D;ops      0 0 0 0 0 0 0 0 D;am       0 0 0 0 0 0 0 0 D;tl       0 0 0 0 0 0 0 0 D;emp      0 0 0 0 0 0 0 0 D;hr       0 0 0 0 0 0 0 0 D;talent   0 0 0 0 0 0 0 0 D;fin      0 0 0 0 0 0 0 0 D;admin    G G + G G G G G D',
  'QA column matrix imports (P5 go-live: nobody reads the hash of a file): every column, every seeded user (+ changed, 0 no row, G guard 42501, P policy 42501, C constraint after the guards, D column not readable)');
select is(array_to_string(array(select pg_temp.colmatrix('setup_requests', '9e000000-0000-4000-8000-000000000005')), ';'),
  'setup_requests: joiner_setup_id person_id kind scope_id role_on_brand handover_from_id note approver_id status decided_at decision_note;founder  G G G G + + + G P G +;bh       G G G G + + + G P G +;dmh      0 0 0 0 0 0 0 0 0 0 0;oh       0 0 0 0 0 0 0 0 0 0 0;hos      0 0 0 0 0 0 0 0 0 0 0;exec     0 0 0 0 0 0 0 0 0 0 0;ops      0 0 0 0 0 0 0 0 0 0 0;am       0 0 0 0 0 0 0 0 0 0 0;tl       0 0 0 0 0 0 0 0 0 0 0;emp      0 0 0 0 0 0 0 0 0 0 0;hr       G G G G + + + G P G +;talent   0 0 0 0 0 0 0 0 0 0 0;fin      0 0 0 0 0 0 0 0 0 0 0;admin    0 0 0 0 0 0 0 0 0 0 0',
  'QA column matrix setup_requests: every column, every seeded user (+ changed, 0 no row, G guard 42501, P policy 42501, C constraint after the guards, D column not readable) (P2-T11: the Founder and the Business Head)');
select is(array_to_string(array(select pg_temp.colmatrix('candidates', '9e000000-0000-4000-8000-000000000007')), ';'),
  'candidates: requisition_id name email source stage stage_at owner_id offer_issued_on offer_accepted joining_on joined consent_on cleared_at;founder  G + D + G G 22023 G G G G 22023 G;bh       G + D + G G 22023 G G G G 22023 G;dmh      0 0 D 0 0 0 0 0 0 0 0 0 0;oh       0 0 D 0 0 0 0 0 0 0 0 0 0;hos      0 0 D 0 0 0 0 0 0 0 0 0 0;exec     0 0 D 0 0 0 0 0 0 0 0 0 0;ops      0 0 D 0 0 0 0 0 0 0 0 0 0;am       0 0 D 0 0 0 0 0 0 0 0 0 0;tl       G G D G G G G G G G G G G;emp      0 0 D 0 0 0 0 0 0 0 0 0 0;hr       G G D G G G G G G G G G G;talent   G + D + G G 22023 G G G G 22023 G;fin      0 0 D 0 0 0 0 0 0 0 0 0 0;admin    0 0 D 0 0 0 0 0 0 0 0 0 0',
  'QA column matrix candidates: every column, every seeded user (+ changed, 0 no row, G guard 42501, P policy 42501, C constraint after the guards, D column not readable) (P4-T07: stage, offer and joining go through move_candidate; 22023: the probe''s recruiter is no recruiter, its day of agreement is in the future) (P2-T11)');
select is(array_to_string(array(select pg_temp.colmatrix('saved_views', '9e000000-0000-4000-8000-000000000018')), ';'),
  'saved_views: person_id page_key name filters shared removed_at;founder  0 0 0 0 0 0;bh       0 0 0 0 0 0;dmh      0 0 0 0 0 0;oh       0 0 0 0 0 0;hos      0 0 0 0 0 0;exec     0 0 0 0 0 0;ops      0 0 0 0 0 0;am       0 0 0 0 0 0;tl       0 0 0 0 0 0;emp      P + + + G +;hr       0 0 0 0 0 0;talent   0 0 0 0 0 0;fin      0 0 0 0 0 0;admin    0 0 0 0 0 0',
  'QA column matrix saved_views: every column, every seeded user (+ changed, 0 no row, G guard 42501, P policy 42501, C constraint after the guards, D column not readable) (P5: the owner takes a view away)');
select is(array_to_string(array(select pg_temp.colmatrix('meetings', '9e000000-0000-4000-8000-000000000009')), ';'),
  'meetings: kind title starts_at ends_at organizer_id brand_id opportunity_id project_id location meet_url gcal_event_id agenda outcome status conflict_reason gcal_synced_at gcal_error;founder  0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;bh       0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;dmh      0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;oh       0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;hos      0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;exec     0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;ops      0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;am       + + + C G P P P + G G + + C + G G;tl       0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;emp      0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;hr       0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;talent   0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;fin      0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;admin    0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0',
  'QA column matrix meetings: every column, every seeded user (+ changed, 0 no row, G guard 42501, P policy 42501, C constraint after the guards, D column not readable)');
select is(array_to_string(array(select pg_temp.colmatrix('decisions', '9e000000-0000-4000-8000-000000000010')), ';'),
  'decisions: title context options recommendation owner_id decider_id required_by impact_if_delayed brand_id status decision decided_at;founder  + + + + G G + + P + + G;bh       + + + + G G + + P + + G;dmh      0 0 0 0 0 0 0 0 0 0 0 0;oh       0 0 0 0 0 0 0 0 0 0 0 0;hos      0 0 0 0 0 0 0 0 0 0 0 0;exec     0 0 0 0 0 0 0 0 0 0 0 0;ops      0 0 0 0 0 0 0 0 0 0 0 0;am       + + + + G G + + P G G G;tl       0 0 0 0 0 0 0 0 0 0 0 0;emp      0 0 0 0 0 0 0 0 0 0 0 0;hr       0 0 0 0 0 0 0 0 0 0 0 0;talent   0 0 0 0 0 0 0 0 0 0 0 0;fin      0 0 0 0 0 0 0 0 0 0 0 0;admin    0 0 0 0 0 0 0 0 0 0 0 0',
  'QA column matrix decisions: every column, every seeded user (+ changed, 0 no row, G guard 42501, P policy 42501, C constraint after the guards, D column not readable)');
-- P3-T10: splits have a fixed form (22023), and nobody writes status, approved_by or approved_at (G: approve_budget_plan()).
select is(array_to_string(array(select pg_temp.colmatrix('budget_plans', '9e000000-0000-4000-8000-000000000011')), ';'),
  'budget_plans: brand_id month total splits status approved_by approved_at;founder  P + + 22023 G G G;bh       P + + 22023 G G G;dmh      0 0 0 0 0 0 0;oh       0 0 0 0 0 0 0;hos      0 0 0 0 0 0 0;exec     0 0 0 0 0 0 0;ops      0 0 0 0 0 0 0;am       P + + 22023 G G G;tl       P + + 22023 G G G;emp      0 0 0 0 0 0 0;hr       0 0 0 0 0 0 0;talent   0 0 0 0 0 0 0;fin      0 0 0 0 0 0 0;admin    0 0 0 0 0 0 0',
  'QA column matrix budget_plans: every column, every seeded user (+ changed, 0 no row, G guard 42501, P policy 42501, C constraint after the guards, D column not readable) (P2-T11)');
-- A post at its first status, with an account (docs/04 note 12). The Account Manager writes none of it. brand_id: the
-- employee's right ends with the brand (P), the others may not move it (G). social_account_id, studio_item_id: none of
-- this brand (P). status: to cancelled, the lead side only. sow_item_id: no line of this brand (G, P2-T04). QC by the
-- Team Lead only at internal review (22023). content_version, worker_ids, views, external_post_id: taken, and ignored.
select is(array_to_string(array(select pg_temp.colmatrix('content_items', '9e000000-0000-4000-8000-000000000013')), ';'),
  'content_items: brand_id social_account_id format title caption planned_publish_at status owner_id designer_id studio_item_id qc_checklist qc_passed_by qc_passed_at client_approved_at published_at published_url publish_correct reach engagements sow_item_id asset_url content_version worker_ids qc_late_reason views external_post_id;founder  P P + + + + + + + P G 22023 G G + C + G G G C + + G + +;bh       P P + + + + + + + P G 22023 G G + C + G G G C + + G + +;dmh      G P + + + + + G G P G G G G + C G G G G C + + G + +;oh       0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;hos      0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;exec     0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;ops      0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;am       G G G G G G G G G G G G G G G G G G G G G G G G G G;tl       G P + + + + + + + P G 22023 G G + C + G G G C + + G + +;emp      P P + + + + G G G P G G G G + C G G G G C + + G + +;hr       0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;talent   0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;fin      0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;admin    0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0',
  'QA column matrix content_items: every column, every seeded user (+ changed, 0 no row, G guard 42501, P policy 42501, C constraint after the guards, D column not readable) (P2-T11)');
select is(array_to_string(array(select pg_temp.colmatrix('campaign_creators', '9e000000-0000-4000-8000-000000000016')), ';'),
  'campaign_creators: campaign_id creator_id status fee deliverables due_on received_on live_url disclosure_ok approved usage_rights_until rights_doc_url reach engagements clicks leads;founder  G G + + + + 22023 22023 22023 22023 + C 22023 22023 22023 22023;bh       G G + + + + 22023 22023 22023 22023 + C 22023 22023 22023 22023;dmh      G G + G + + 22023 22023 G G + C 22023 22023 22023 22023;oh       0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;hos      0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;exec     0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;ops      0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;am       G G G G G G G G G G G G G G G G;tl       G G + + + + 22023 22023 22023 22023 + C 22023 22023 22023 22023;emp      G G + G + + 22023 22023 G G + C 22023 22023 22023 22023;hr       0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;talent   0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;fin      0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0;admin    0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0',
  'QA column matrix campaign_creators (P3-T07: on the shortlist, 22023 = not before the content or the post is there; the AM fills nothing but the client''s answer to a submitted creator): every column, every seeded user (+ changed, 0 no row, G guard 42501, P policy 42501, C constraint after the guards, D column not readable) (P2-T11: the Founder and the Business Head)');
select is(array_to_string(array(select pg_temp.selfmatrix()), ';'),
  'self: auth_user_id work_email full_name display_name role unit_id department_id manager_id designation employee_code probation_ends_on employment_status employment_type joined_on exit_on work_phone location daily_update_required capacity_points_per_week working_days avatar_url first_sign_in_at welcome_sent_at setup_completed_at role_changed_at;founder  D G G G G G G G G G G G G G G G G G G G + G G G G;bh       D G G G G G G G G G G G G G G G G G G G + G G G G;dmh      D G G G G G G G G G G G G G G G G G G G + G G G G;oh       D G G G G G G G G G G G G G G G G G G G + G G G G;hos      D G G G G G G G G G G G G G G G G G G G + G G G G;exec     D G G G G G G G G G G G G G G G G G G G + G G G G;ops      D G G G G G G G G G G G G G G G G G G G + G G G G;am       D G G G G G G G G G G G G G G G G G G G + G G G G;tl       D G G G G G G G G G G G G G G G G G G G + G G G G;emp      D G G G G G G G G G G G G G G G G G G G + G G G G;hr       D G G G G G G G G G G G G G G G G G G G + G G G G;talent   D G G G G G G G G G G G G G G G G G G G + G G G G;fin      D G G G G G G G G G G G G G G G G G G G + G G G G;admin    D G G G G G G G G G G G G G G G G G G G + G G G G',
  'QA column matrix self: every column, every seeded user (+ changed, 0 no row, G guard 42501, P policy 42501, C constraint after the guards, D column not readable)');
select is(to_regprocedure('public.approve_contract(uuid,jsonb)') is null and to_regprocedure('public.approve_contract(uuid)') is null, true, 'P2-T02 (Q-15): no contract approval');
select is(to_regprocedure('public.approve_proposal(uuid,jsonb)') is null and to_regprocedure('public.approve_proposal(uuid)') is null, true, 'P2-T02 (Q-15): no proposal approval');
-- P1-T20 (QA P1-T04b O-11): Talent leads the talent department, and a department lead keeps the role
-- until the post is handed on; hand it on first, so this checks the role rule alone.
update public.departments set lead_person_id = null where code = 'talent';
select is(pg_temp.matrix('select public.set_person_role(''a0000000-0000-4000-8000-000000000012'', ''sales_exec'')'), pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501'), 'QA set_person_role: Talent to sales_exec by Founder, BH, HR');
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000012' where code = 'talent';
select is(pg_temp.matrix('select public.set_person_role(''a0000000-0000-4000-8000-000000000010'', ''team_lead'')'), pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'), 'QA set_person_role: Employee to team_lead by Founder and BH only');
select is(pg_temp.matrix('select public.set_person_role(''a0000000-0000-4000-8000-000000000010'', ''business_head'')'), pg_temp.want('1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'), 'QA set_person_role: Employee to business_head by the Founder only');
select is(pg_temp.matrix('select public.set_person_role(''a0000000-0000-4000-8000-000000000002'', ''employee'')'), pg_temp.want('1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'), 'QA set_person_role: the BH row by the Founder only');
select is(pg_temp.matrix('select public.set_person_role(public.current_person_id(), ''founder'')'), pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'), 'QA set_person_role: nobody on their own row');
select is(pg_temp.matrix('select public.edit_top_person(''a0000000-0000-4000-8000-000000000002'', ''{"location": "Mumbai"}'')'), pg_temp.want('1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'), 'QA edit_top_person: the Founder on the BH row only');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000001', $q$ select public.edit_top_person('a0000000-0000-4000-8000-000000000010', '{"designation": "x"}') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000001', $q$ select public.edit_top_person('a0000000-0000-4000-8000-000000000002', '{"role": "employee"}') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000001', $q$ select public.edit_top_person('a0000000-0000-4000-8000-000000000002', '[1]') $q$),
  '42501 42501 22023', 'QA edit_top_person: not on an Employee row, not the role key, only a JSON object');
select is(pg_temp.matrix('update public.people set avatar_url = ''https://x.test/a.png'', designation = ''Boss'' where id = public.current_person_id()'), pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'), 'QA people: own avatar plus another column in one statement is refused for everyone');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009', $q$ update public.people set capacity_points_per_week = 25, location = 'Pune' where id = 'a0000000-0000-4000-8000-000000000010' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000009', $q$ update public.people set capacity_points_per_week = 25 where id = 'a0000000-0000-4000-8000-000000000010' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000009', $q$ update public.people set capacity_points_per_week = 25 where id = 'a0000000-0000-4000-8000-000000000012' $q$),
  '42501 1 0', 'QA people: the TL changes only the capacity of a person in its line (mixed refused; Talent not in its line)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000013', 'update public.brands set legal_name = ''L'', gstin = ''G'', notes = ''n'' where id = ''b0000000-0000-4000-8000-000000000001''') || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000013', 'update public.brands set legal_name = ''L'', gstin = ''G'' where id = ''b0000000-0000-4000-8000-000000000001''') || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000008', 'update public.brands set name = ''N'', kind = ''internal'' where id = ''b0000000-0000-4000-8000-000000000001''') || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000013', 'update public.contracts set number = ''K-1'', status = ''active'' where id = ''9e000000-0000-4000-8000-000000000001''') || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000013', 'update public.contracts set number = ''K-1'', gst_rate = 12, payment_terms_days = 15 where id = ''9e000000-0000-4000-8000-000000000001''') || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000009', 'update public.departments set daily_update_fields = ''[]'', name = ''Social'' where code = ''social_media''') || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000009', 'update public.candidates set stage = ''screened'', source = ''x'' where id = ''9e000000-0000-4000-8000-000000000007''') || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', 'update public.alerts set ack_note = ''x'', severity = ''low'' where id = ''9e000000-0000-4000-8000-000000000003''') || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000014', 'update public.imports set status = ''cancelled'', file_name = ''c.csv'' where id = ''9e000000-0000-4000-8000-000000000004''') || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011', 'update public.setup_requests set note = ''n'', scope_id = ''b0000000-0000-4000-8000-000000000002'' where id = ''9e000000-0000-4000-8000-000000000005''') || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000013', 'insert into public.brands (id, slug, name, account_manager_id) values (''b0000000-0000-4000-8000-000000000001'', ''demo-foods'', ''X'', ''a0000000-0000-4000-8000-000000000008'') on conflict (id) do update set notes = ''n'''),
  '42501 1 42501 42501 1 42501 42501 42501 42501 42501 42501', 'QA mixed statements: an allowed column with a forbidden one is refused whole (Finance, AM, TL, uploader, HR; the upsert route). The alert owner''s statement (8th: ack_note with severity) is refused by P1-T13''s alert column guard, since severity is set by the engine (QA D-3)');
select is((select string_agg(s || '=' || pg_temp.ins('a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000010', s), ' ' order by o)
  from unnest(enum_range(null::public.task_status)::text[]) with ordinality x(s, o)),
  'draft=1 assigned=1 acknowledged=42501 in_progress=42501 blocked=42501 submitted=42501 under_review=42501 changes_requested=42501 approved=42501 closed=42501 cancelled=42501',
  'QA N-1: the Employee files its own task only as draft or assigned');
select is((select string_agg(s || '=' || pg_temp.ins('a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000009', s), ' ' order by o)
  from unnest(enum_range(null::public.task_status)::text[]) with ordinality x(s, o)),
  'draft=1 assigned=1 acknowledged=42501 in_progress=42501 blocked=42501 submitted=42501 under_review=42501 changes_requested=42501 approved=42501 closed=42501 cancelled=42501',
  'QA N-1: the TL files its own task only as draft or assigned');
select is((select string_agg(who || ' ' || (a.nonrem = b.nonrem)::text || ' ' || split_part(a.par, ',', 1), ' | ' order by n) from pg_temp.now05d a join pg_temp.then02c b using (n, who)),
  'founder true 0 mism | bh false 0 mism | dmh true 0 mism | oh true 0 mism | hos true 0 mism | exec true 0 mism | ops true 0 mism | am true 0 mism | tl true 0 mism | emp true 0 mism | hr true 0 mism | talent true 0 mism | fin true 0 mism | admin true 0 mism',
  'QA 05d: audit rows of the other tables read exactly as under 02c for all users but the Business Head, who reads them since P2-T11; can_read_audit_content(id) equals the select on every audit row');
select is((select string_agg(a.table_name || ':' || coalesce(a.record_id::text, '-'), ' ' order by a.table_name, a.record_id) from pg_temp.allaud a
   where a.table_name in ('threads', 'thread_messages', 'thread_participants', 'message_reactions', 'attachments', 'reviews') and not a.f_reads),
  'attachments:9e100000-0000-4000-8000-000000000004 thread_messages:09100000-0000-4000-8000-000000000005 thread_participants:- threads:09000000-0000-4000-8000-000000000004 threads:09000000-0000-4000-8000-000000000004',
  'QA 05d: the Founder does not read the HR person remark (T4) or the person attachment through audit_log (the HR request review he does since P2-T11); everything else it reads');
select is(pg_temp.val_as('a0000000-0000-4000-8000-000000000001', $q$ select public.can_read_audit_content(-1)::text || public.can_read_audit_content(999999999)::text $q$)
  || ' ' || has_function_privilege('authenticated', 'public.can_see_thread_audit_row(text,uuid,jsonb,jsonb)', 'execute')::text
  || ' ' || has_function_privilege('anon', 'public.can_read_audit_content(bigint)', 'execute')::text,
  'falsefalse false false', 'QA R2-L1: made-up audit ids give false; the image-taking check is not callable by signed-in users');
select is(pg_temp.svc($q$ insert into public.audit_log (action, table_name, at) values ('export', 'brands', now() - interval '1 year') $q$)
  || ' | ' || pg_temp.svc($q$ insert into public.audit_log (action, table_name, before) values ('export', 'brands', '{}') $q$)
  || ' | ' || pg_temp.svc($q$ insert into public.audit_log (action, table_name, after) values ('export', 'brands', '{}') $q$)
  || ' | ' || pg_temp.svc($q$ insert into public.audit_log (actor_id, actor_role, action, table_name, record_id, ip) values ('a0000000-0000-4000-8000-000000000001', 'founder', 'sign_in', null, null, '10.0.0.2') $q$),
  '42501 | 42501 | 42501 | ok', 'QA P1-T05b L2: service_role inserts audit rows only through its six columns');

select is(pg_temp.matrix($q$ update public.proposals set status = 'approved' where id = '9e000000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('P0001 P0001 0 0 P0001 P0001 P0001 P0001 0 0 0 0 0 0'),
  'QA D-1 (P2-T02, Q-15): a proposal is not approved, by anyone (P2-T11: the Founder reaches the row now, and the guard refuses)');
select is(pg_temp.matrix($q$ insert into public.proposals (opportunity_id, version, status) values ('c0000000-0000-4000-8000-000000000006', 3, 'approved') $q$),
  pg_temp.want('P0001 P0001 P0001 P0001 P0001 P0001 P0001 P0001 P0001 P0001 P0001 P0001 P0001 P0001'),
  'QA D-1: nobody files a proposal already approved');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set started_at = '2020-01-01' where id = '27e10000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set acknowledged_at = '2020-01-01' where id = '27e10000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set submitted_at = '2020-01-01' where id = '27e10000-0000-4000-8000-000000000001' $q$),
  '42501 42501 42501', 'QA D-2: the assignee never hand-writes acknowledged_at, started_at or submitted_at (P1-T04m round 2 criterion)');
-- QA D-3 (alert acknowledged_by / acknowledged_at) was routed to P1-T13, whose own alert guard owns the alert
-- columns; P1-T04b round 3 dropped 05c's alerts rule, so this file drops the D-3 assertion (plan 37 -> 36).

select * from finish();
rollback;

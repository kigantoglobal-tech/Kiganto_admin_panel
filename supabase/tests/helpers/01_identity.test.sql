-- P1-T02: current_person_id, my_role, is_top, in_line_of (docs/04 §4).
-- Uses the 14 fictional seeded people (supabase/seed.sql). Reporting lines:
--   Founder(01) > Business Head(02) > DMH(03) > Team Lead(09) > Employee(10)
--   Business Head(02) > Head of Sales(05) > Sales exec(06)
-- Sign-in is simulated with request.jwt.claims (auth.uid() reads its "sub"). Each seeded person gets
-- auth_user_id = their own id, inside this rolled-back transaction.
begin;
select plan(45);

update public.people set auth_user_id = id where id::text like 'a0000000-0000-4000-8000-0000000000%';

create function pg_temp.sign_in(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
$$;

-- ---- shape: security definer, stable, search_path = public, pg_temp, grants ---------------------------------
select ok(p.prosecdef, p.proname || ' is security definer')
from pg_proc p where p.oid in ('public.current_person_id()'::regprocedure, 'public.my_role()'::regprocedure,
                               'public.is_top()'::regprocedure, 'public.in_line_of(uuid)'::regprocedure)
order by p.proname;
select is(p.provolatile, 's', p.proname || ' is stable')
from pg_proc p where p.oid in ('public.current_person_id()'::regprocedure, 'public.my_role()'::regprocedure,
                               'public.is_top()'::regprocedure, 'public.in_line_of(uuid)'::regprocedure)
order by p.proname;
select ok('search_path=public, pg_temp' = any (p.proconfig), p.proname || ' sets search_path = public, pg_temp')
from pg_proc p where p.oid in ('public.current_person_id()'::regprocedure, 'public.my_role()'::regprocedure,
                               'public.is_top()'::regprocedure, 'public.in_line_of(uuid)'::regprocedure)
order by p.proname;
select ok(has_function_privilege('authenticated', 'public.in_line_of(uuid)', 'execute'), 'authenticated may call in_line_of');
select ok(not has_function_privilege('anon', 'public.in_line_of(uuid)', 'execute'), 'anon may not call in_line_of');
select ok(not has_function_privilege('anon', 'public.my_role()', 'execute'), 'anon may not call my_role');

-- ---- signed out ---------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '', true);
select is(public.current_person_id(), null, 'signed out: current_person_id is null');
select is(public.my_role(), null, 'signed out: my_role is null');
select is(public.is_top(), false, 'signed out: is_top is false');
select is(public.in_line_of('a0000000-0000-4000-8000-000000000010'), false, 'signed out: in_line_of is false');

-- ---- Founder ------------------------------------------------------------------------------------------
select pg_temp.sign_in('a0000000-0000-4000-8000-000000000001');
select is(public.current_person_id(), 'a0000000-0000-4000-8000-000000000001'::uuid, 'founder: current_person_id');
select is(public.my_role(), 'founder'::public.app_role, 'founder: my_role');
select is(public.is_top(), true, 'founder: is_top');
select is(public.in_line_of('a0000000-0000-4000-8000-000000000001'), true, 'founder: in line of self');
select is(public.in_line_of('a0000000-0000-4000-8000-000000000010'), true, 'founder: in line of the employee (4 levels down)');
select is(public.in_line_of(null), false, 'founder: in_line_of(null) is false');
select is(public.in_line_of(gen_random_uuid()), false, 'founder: in_line_of(unknown id) is false');

-- ---- Business Head --------------------------------------------------------------------------------------
select pg_temp.sign_in('a0000000-0000-4000-8000-000000000002');
select is(public.is_top(), true, 'business head: is_top');
select is(public.in_line_of('a0000000-0000-4000-8000-000000000006'), true, 'business head: in line of the sales exec');
select is(public.in_line_of('a0000000-0000-4000-8000-000000000001'), false, 'business head: not in line of the founder');

-- ---- Team Lead --------------------------------------------------------------------------------------------
select pg_temp.sign_in('a0000000-0000-4000-8000-000000000009');
select is(public.my_role(), 'team_lead'::public.app_role, 'team lead: my_role');
select is(public.is_top(), false, 'team lead: not top');
select is(public.in_line_of('a0000000-0000-4000-8000-000000000010'), true, 'team lead: in line of own report');
select is(public.in_line_of('a0000000-0000-4000-8000-000000000003'), false, 'team lead: not in line of own manager');
select is(public.in_line_of('a0000000-0000-4000-8000-000000000006'), false, 'team lead: not in line of another branch');

-- ---- Employee -------------------------------------------------------------------------------------------
select pg_temp.sign_in('a0000000-0000-4000-8000-000000000010');
select is(public.in_line_of('a0000000-0000-4000-8000-000000000010'), true, 'employee: in line of self');
select is(public.in_line_of('a0000000-0000-4000-8000-000000000009'), false, 'employee: not in line of own manager');

-- ---- Exited report: the manager keeps the line (handover) -------------------------------------------------
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000010';
select pg_temp.sign_in('a0000000-0000-4000-8000-000000000009');
select is(public.in_line_of('a0000000-0000-4000-8000-000000000010'), true, 'team lead: still in line of an exited report');

-- ---- Exited caller: null and false ----------------------------------------------------------------------
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000009';
select is(public.current_person_id(), null, 'exited: current_person_id is null');
select is(public.my_role(), null, 'exited: my_role is null');
select is(public.is_top(), false, 'exited: is_top is false');
select is(public.in_line_of('a0000000-0000-4000-8000-000000000009'), false, 'exited: not even in line of self');
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000001';
select pg_temp.sign_in('a0000000-0000-4000-8000-000000000001');
select is(public.is_top(), false, 'exited founder: is_top is false');
update public.people set employment_status = 'active'
where id in ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009',
             'a0000000-0000-4000-8000-000000000010');

-- ---- Depth limit 6 and cycles ------------------------------------------------------------------------------
-- Three fictional people below the employee: X1 > X2 > X3. From X2 the founder is 6 levels up; from X3, 7.
insert into public.people (id, work_email, full_name, role, unit_id, manager_id)
select v.id::uuid, v.email, v.name, 'employee', u.id, v.manager::uuid
from (values
  ('a0000000-0000-4000-8000-0000000000f1', 'x1.test@kigantoglobal.test', 'X1 Test', 'a0000000-0000-4000-8000-000000000010'),
  ('a0000000-0000-4000-8000-0000000000f2', 'x2.test@kigantoglobal.test', 'X2 Test', 'a0000000-0000-4000-8000-0000000000f1'),
  ('a0000000-0000-4000-8000-0000000000f3', 'x3.test@kigantoglobal.test', 'X3 Test', 'a0000000-0000-4000-8000-0000000000f2')
) v(id, email, name, manager)
cross join (select id from public.business_units where code = 'agency') u;
select pg_temp.sign_in('a0000000-0000-4000-8000-000000000001');
select is(public.in_line_of('a0000000-0000-4000-8000-0000000000f2'), true, 'founder: in line 6 levels down');
select is(public.in_line_of('a0000000-0000-4000-8000-0000000000f3'), false, 'founder: not in line 7 levels down (depth 6)');

-- A manager cycle Y1 <-> Y2 ends (depth limit) instead of looping.
insert into public.people (id, work_email, full_name, role, unit_id)
select v.id::uuid, v.email, v.name, 'employee', u.id
from (values
  ('a0000000-0000-4000-8000-0000000000e1', 'y1.test@kigantoglobal.test', 'Y1 Test'),
  ('a0000000-0000-4000-8000-0000000000e2', 'y2.test@kigantoglobal.test', 'Y2 Test')
) v(id, email, name)
cross join (select id from public.business_units where code = 'agency') u;
update public.people set manager_id = 'a0000000-0000-4000-8000-0000000000e2' where id = 'a0000000-0000-4000-8000-0000000000e1';
update public.people set manager_id = 'a0000000-0000-4000-8000-0000000000e1' where id = 'a0000000-0000-4000-8000-0000000000e2';
select is(public.in_line_of('a0000000-0000-4000-8000-0000000000e1'), false, 'cycle: founder not in line, and the walk ends');

select * from finish();
rollback;

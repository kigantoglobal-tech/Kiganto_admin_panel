-- P1-T08: public.search_records, the search behind the command palette (docs/09 §3).
--
-- Part 1, shape (tests 1 to 32): SECURITY INVOKER, stable, search_path = public, pg_temp, the arguments
-- (p_query text, p_limit integer default 5), the returned columns (no hidden or pii column), EXECUTE for
-- authenticated only, and the limits: query length, LIKE wildcards escaped, the per-kind cap, the order.
-- The limits are checked as postgres, the owner of the tables, which RLS does not apply to.
--
-- Part 2, scope (tests 33 to 103): what each of the 14 seeded people finds, signed in as them. RLS
-- decides; the function adds nothing. The expectations follow docs/04 §1 and §3 and the P1-T03 and
-- P1-T04 policies (brands and opportunities from their own columns, members and grants; people for every
-- person with access; tasks by docs/04 §3 "Tasks and projects"). Until those policies are merged, RLS is
-- on with no policy, authenticated reads no row, and every "finds" expectation fails by design (the
-- "does not find" ones pass). Do not weaken these to pass: merge P1-T03 and P1-T04 first.
--
-- Fictional seed rows only (supabase/seed.sql), inside a rolled-back transaction. The seed has no
-- contracts, so no brand is reached through a department's contract service here.
begin;
select plan(103);

-- =====================================================================================================
-- Part 1: shape
-- =====================================================================================================
select has_function('public', 'search_records', array['text', 'integer'],
  'public.search_records(text, integer) exists');
select is(pg_get_function_arguments('public.search_records(text, integer)'::regprocedure),
  'p_query text, p_limit integer DEFAULT 5', 'arguments: p_query text, p_limit integer default 5');
select is(pg_get_function_result('public.search_records(text, integer)'::regprocedure),
  'TABLE(kind text, id uuid, ref text, label text, detail text, status text)',
  'returns kind, id, ref, label, detail, status and nothing else');
select ok(not p.prosecdef, 'search_records is SECURITY INVOKER (RLS decides what each person finds)')
from pg_proc p where p.oid = 'public.search_records(text, integer)'::regprocedure;
select is(p.provolatile, 's', 'search_records is stable')
from pg_proc p where p.oid = 'public.search_records(text, integer)'::regprocedure;
select is(p.proconfig, array['search_path=public, pg_temp'], 'search_records sets search_path = public, pg_temp (and nothing else)')
from pg_proc p where p.oid = 'public.search_records(text, integer)'::regprocedure;

-- Grants: EXECUTE for authenticated only.
select is(array(select r.rolname::text
                from pg_proc p cross join lateral aclexplode(p.proacl) a
                join pg_roles r on r.oid = a.grantee
                where p.oid = 'public.search_records(text, integer)'::regprocedure
                  and a.grantee <> p.proowner and a.privilege_type = 'EXECUTE'
                order by 1),
  array['authenticated'], 'EXECUTE is granted to authenticated and to no other role');
select ok(not exists (select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
                      where p.oid = 'public.search_records(text, integer)'::regprocedure and a.grantee = 0),
  'no EXECUTE for PUBLIC');
select ok(has_function_privilege('authenticated', 'public.search_records(text, integer)', 'execute'),
  'authenticated may call search_records');
select ok(not has_function_privilege('anon', 'public.search_records(text, integer)', 'execute'),
  'anon may not call search_records');
select ok(not has_function_privilege('service_role', 'public.search_records(text, integer)', 'execute'),
  'service_role may not call search_records');
set local role anon;
select throws_ok($$ select * from public.search_records('Demo Foods') $$, '42501', null,
  'anon: calling search_records is refused');
reset role;

-- Limits, as the table owner (postgres sees every row, so a refusal here is the function's own).
select is((select count(*)::int from public.search_records(null)), 0, 'a null query finds nothing');
select is((select count(*)::int from public.search_records('')), 0, 'an empty query finds nothing');
select is((select count(*)::int from public.search_records('D')), 0, 'a 1-character query finds nothing');
select is((select count(*)::int from public.search_records('   D   ')), 0, 'the query is trimmed before the length check');
select is((select count(*)::int from public.search_records(repeat('a', 101))), 0, 'a query over 100 characters finds nothing');
select lives_ok($$ select * from public.search_records(repeat('a', 100)) $$, 'a 100-character query runs');
select is((select count(*)::int from public.search_records('Demo Foods') where kind = 'brand'), 1,
  'a brand is found by its name');
select is((select count(*)::int from public.search_records('DEMO-FOODS') where kind = 'brand'), 1,
  'a brand is found by its slug, whatever the case');
select is((select ref from public.search_records('kg-1017') where kind = 'task'), 'KG-1017',
  'a task is found by its key, whatever the case');
select is((select count(*)::int from public.search_records('%%')), 0, '"%%" is not a wildcard: finds nothing');
select is((select count(*)::int from public.search_records('__')), 0, '"__" is not a wildcard: finds nothing');
select is((select count(*)::int from public.search_records('d%s')), 0, '"%" inside a query matches only itself');
select is((select count(*)::int from public.search_records(E'\\%')), 0, 'a backslash matches only itself');
select is((select count(*)::int from public.search_records('test') where kind = 'person'), 5,
  'at most 5 rows per kind by default (14 people contain "test")');
select is((select count(*)::int from public.search_records('test', 100) where kind = 'person'), 10,
  'p_limit is capped at 10 per kind');
select is((select count(*)::int from public.search_records('test', 0) where kind = 'person'), 1,
  'p_limit 0 counts as 1');
select is((select count(*)::int from public.search_records('test', -5) where kind = 'person'), 1,
  'a negative p_limit counts as 1');
select is((select count(*)::int from public.search_records('test', null) where kind = 'person'), 5,
  'a null p_limit counts as the default, 5');
select is(array(select kind from (select s.kind, min(s.n) as first
                                  from public.search_records('te', 10) with ordinality as s(kind, id, ref, label, detail, status, n)
                                  group by s.kind) k
                order by k.first),
  array['brand', 'task', 'person', 'opportunity'], 'results come in the order brands, tasks, people, opportunities');
select is((select label from public.search_records('test') where kind = 'person' limit 1), 'Asha Test',
  'within a kind, equal matches are ordered by label');

-- =====================================================================================================
-- Part 2: scope per seeded person
-- =====================================================================================================
-- Inside this transaction each seeded person is linked to a fictional auth user whose id is the person
-- id. pg_temp.finds(person, query, kind) signs in as that person (request.jwt.claims sub, and SET LOCAL
-- ROLE authenticated), calls the function, goes back to postgres and answers 'found', 'not found', or
-- the SQLSTATE of an error.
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

create function pg_temp.finds(p_person uuid, p_query text, p_kind text) returns text language plpgsql as $$
declare
  v_found boolean;
  v_result text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_person, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    select exists (select 1 from public.search_records(p_query) s where s.kind = p_kind) into v_found;
    v_result := case when v_found then 'found' else 'not found' end;
  exception when others then
    v_result := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v_result;
end $$;

-- The expectation table: who should find which record. Y = found, N = not found.
create temp table expected (query text, kind text, who text, finds boolean, why text) on commit drop;

-- Brand "Mock Motors" (AM: the Account Manager; members: the AM and the social media Team Lead).
-- Founder, Business Head, Head of Sales, Sales Ops and Finance see every brand (docs/04 §3 Brands);
-- the AM through account_manager_id, the Team Lead as a member. The Digital Marketing Head and the
-- Operations Head reach brands only through Agency or granted-unit services, and the seed has no
-- contracts. Sales exec, employee (not a member), HR, Talent and Portal Admin: none.
insert into expected select 'Mock Motors', 'brand', w.who, w.finds, 'docs/04 §3 Brands, P1-T03 can_see_brand'
from (values ('founder', true), ('bh', true), ('dmh', false), ('oh', false), ('hos', true), ('exec', false),
             ('ops', true), ('am', true), ('tl', true), ('emp', false), ('hr', false), ('talent', false),
             ('fin', true), ('admin', false)) w(who, finds);

-- Brand "Demo Foods" (same AM; members: the AM, the Team Lead and the Employee): the employee finds it.
insert into expected select 'Demo Foods', 'brand', w.who, w.finds, 'docs/04 §1 employee: brands they are a member of'
from (values ('founder', true), ('bh', true), ('dmh', false), ('oh', false), ('hos', true), ('exec', false),
             ('ops', true), ('am', true), ('tl', true), ('emp', true), ('hr', false), ('talent', false),
             ('fin', true), ('admin', false)) w(who, finds);

-- Task KG-1017 "Escalation call with Mock Motors on return on ad spend": assigned by the Head of Sales
-- to the Account Manager, department account_management (shared unit). docs/04 §3 Tasks and projects:
-- Founder R, Business Head RW, Head of Sales S (sales, sales ops and AM people), AM own and S, Sales exec
-- and Sales Ops own only, Employee own only, HR, Talent, Finance and Portal Admin none; the Digital
-- Marketing Head (Agency) and the Operations Head (Studio and Tech grants) are outside this department.
insert into expected select 'KG-1017', 'task', w.who, w.finds, 'docs/04 §3 Tasks and projects (P1-T04)'
from (values ('founder', true), ('bh', true), ('dmh', false), ('oh', false), ('hos', true), ('exec', false),
             ('ops', false), ('am', true), ('emp', false), ('hr', false), ('talent', false),
             ('fin', false), ('admin', false)) w(who, finds);
-- The Team Lead (Isha) finds it, though she is not in account_management: she is a member of the brand
-- Mock Motors (brand_members, social media). docs/04 §3 gives a TL S on tasks, and S includes own
-- brands. P1-T04's can_see_task_row counts tasks on a delivery brand: one that can_see_brand gives a role
-- outside the all-brands readers (Founder, BH, Head of Sales, Sales Ops, Finance), here as a member
-- (private.delivery_brand). supabase/tests/rls/15_work.test.sql counts task 17 for the TL the same way.
insert into expected values ('KG-1017', 'task', 'tl', true,
  'docs/04 §3 Tasks and projects S: a brand she is a member of, P1-T04 delivery_brand');

-- Person "Nikhil Test" (Portal Admin): the people directory is readable by every role (docs/04 §3).
insert into expected select 'Nikhil Test', 'person', w.who, true, 'docs/04 §3 People directory: R for every role'
from (values ('founder'), ('bh'), ('dmh'), ('oh'), ('hos'), ('exec'), ('ops'), ('am'), ('tl'), ('emp'),
             ('hr'), ('talent'), ('fin'), ('admin')) w(who);

-- Opportunity "Trial Tea Company" (OPP-0001, a new lead: no owner, no AM). docs/04 §3 Sales pipeline:
-- Founder, Business Head, Head of Sales, Sales Ops and Finance read every opportunity; the Sales exec
-- and the AM only their own or assigned ones; the Team Lead gets a brief only through a proposal; the
-- other roles none.
insert into expected select 'Trial Tea', 'opportunity', w.who, w.finds, 'docs/04 §3 Sales pipeline, P1-T03 can_see_opportunity'
from (values ('founder', true), ('bh', true), ('dmh', false), ('oh', false), ('hos', true), ('exec', false),
             ('ops', true), ('am', false), ('tl', false), ('emp', false), ('hr', false), ('talent', false),
             ('fin', true), ('admin', false)) w(who, finds);

select is(pg_temp.finds(u.id, e.query, e.kind),
          case when e.finds then 'found' else 'not found' end,
          format('%s %s the %s "%s" (%s)', u.who, case when e.finds then 'finds' else 'does not find' end,
                 e.kind, e.query, e.why))
from expected e join users u using (who)
order by case e.kind when 'brand' then 1 when 'task' then 2 when 'person' then 3 else 4 end, e.query desc, u.n;

-- A session that belongs to no person (not linked, or exited) finds nothing at all.
select is((select count(*)::int from (
             select pg_temp.finds('e2e08000-0000-4000-8000-0000000000ff', 'te', k.kind) as r
             from (values ('brand'), ('task'), ('person'), ('opportunity')) k(kind)) x
           where x.r <> 'not found'), 0,
  'a session that belongs to no person finds no brand, task, person or opportunity');

select * from finish();
rollback;

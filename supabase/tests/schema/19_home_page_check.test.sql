-- P1-T19 (P1-T04b security round 2, R2-L3): role_profiles.home_page is home/<layout>, and every
-- get_started_steps link_path is an app path (one leading "/", no "//", no scheme, no backslash or
-- white space, never javascript:). Migration 20261224100000_19_home_page_check.sql.
-- Written as postgres: the checks bind every writer, so no role switching is needed here; who may
-- write which column stays pinned by rls/21_people and rls/29_column_guards.
begin;
select plan(31);

select has_check('public', 'role_profiles', 'role_profiles has check constraints');
select ok(exists (select 1 from pg_constraint where conname = 'role_profiles_home_page_check'
                    and conrelid = 'public.role_profiles'::regclass and convalidated),
  'role_profiles_home_page_check exists and is validated');
select ok(exists (select 1 from pg_constraint where conname = 'role_profiles_get_started_steps_check'
                    and conrelid = 'public.role_profiles'::regclass and convalidated),
  'role_profiles_get_started_steps_check exists and is validated');

-- The seeded values (spec.py role_profile_rows) all pass: one row per role, home/<role>.
select is((select count(*)::int from public.role_profiles where home_page = 'home/' || role::text), 14,
  'every seeded role has home_page home/<role>');
select is((select count(*)::int from public.role_profiles, jsonb_array_elements(get_started_steps) s
           where s ->> 'link_path' !~ '^/'), 0, 'every seeded get_started_steps link_path starts with /');

create function pg_temp.steps(p jsonb) returns text language sql as $$
  update public.role_profiles set get_started_steps = p where role = 'employee' returning 'ok';
$$;
create function pg_temp.home(p text) returns text language sql as $$
  update public.role_profiles set home_page = p where role = 'employee' returning 'ok';
$$;
create function pg_temp.path(p text) returns text language sql as $$
  select pg_temp.steps(jsonb_build_array(jsonb_build_object('code', 'x', 'label', 'X', 'link_path', p,
                                                            'required', true, 'due_working_days', 1)));
$$;

-- Accepted app paths.
select lives_ok($$ select pg_temp.path('/updates') $$, 'link_path /updates is accepted');
select lives_ok($$ select pg_temp.path('/?tour=1') $$, 'link_path /?tour=1 is accepted');
select lives_ok($$ select pg_temp.path('/people/me?tab=policies') $$, 'link_path with a query is accepted');
select lives_ok($$ select pg_temp.path('/kpis?tab=targets#weights') $$, 'link_path with a fragment is accepted');
select lives_ok($$ select pg_temp.steps('[]') $$, 'no steps at all is accepted');

-- Refused: other hosts, schemes and tricks browsers turn into another host.
select throws_ok($$ select pg_temp.path('javascript:alert(1)') $$, '23514', null, 'javascript: is refused');
select throws_ok($$ select pg_temp.path('/x?go=JavaScript:void0') $$, '23514', null,
  'javascript: is refused anywhere in the path, any case');
select throws_ok($$ select pg_temp.path('//evil.example') $$, '23514', null, 'a protocol-relative //host is refused');
select throws_ok($$ select pg_temp.path('https://evil.example') $$, '23514', null, 'an https: URL is refused');
select throws_ok($$ select pg_temp.path('data:text/html,x') $$, '23514', null, 'a data: URL is refused');
select throws_ok($$ select pg_temp.path('/' || chr(92) || 'evil.example') $$, '23514', null,
  'a backslash after the slash (browsers read /\x as //x) is refused');
select throws_ok($$ select pg_temp.path('/' || chr(9) || '/evil.example') $$, '23514', null,
  'a tab (browsers drop it, leaving //) is refused');
select throws_ok($$ select pg_temp.path(' /updates') $$, '23514', null, 'a leading space is refused');
select throws_ok($$ select pg_temp.path('/a//b') $$, '23514', null, '// anywhere is refused');
select throws_ok($$ select pg_temp.path('updates') $$, '23514', null, 'a relative path is refused');
select throws_ok($$ select pg_temp.path('') $$, '23514', null, 'an empty link_path is refused');

-- Refused: shapes that are not the spec's [{..., link_path, ...}].
select throws_ok($$ select pg_temp.steps('[{"code": "x"}]') $$, '23514', null, 'a step without link_path is refused');
select throws_ok($$ select pg_temp.steps('[{"link_path": 5}]') $$, '23514', null, 'a number link_path is refused');
select throws_ok($$ select pg_temp.steps('[{"link_path": ["/x"]}]') $$, '23514', null, 'an array link_path is refused');
select throws_ok($$ select pg_temp.steps('["/x"]') $$, '23514', null, 'a bare string step is refused');
select throws_ok($$ select pg_temp.steps('{"link_path": "/x"}') $$, '23514', null, 'an object instead of an array is refused');
select throws_ok($$ select pg_temp.steps('[{"link_path": "/ok"}, {"link_path": "//bad"}]') $$, '23514', null,
  'one bad step among good ones is refused');

-- home_page.
select lives_ok($$ select pg_temp.home('home/team_lead') $$, 'home_page home/team_lead is accepted');
select throws_ok($$ select pg_temp.home('home/employee?v=2') $$, '23514', null, 'home_page with a query is refused');
select throws_ok($$ select pg_temp.home('/home/employee') $$, '23514', null, 'home_page as a path is refused');
select throws_ok($$ select pg_temp.home('https://evil.example') $$, '23514', null, 'home_page as a URL is refused');

select * from finish();
rollback;

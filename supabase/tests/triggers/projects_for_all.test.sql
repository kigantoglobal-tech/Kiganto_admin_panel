-- P5 Projects (20261227130000_46_projects_for_all): what New project offers and to whom, create_project (the project with its
-- steps, or neither), and the checks of a project's text, health, dates and owner outside AI and Tech.
begin;
select plan(41);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- People by role (seed): 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am (b1 to b6), 09 tl (social
-- media), 10 emp (social media), 11 hr, 12 talent, 13 fin, 14 admin.
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.b(n int) returns uuid language sql immutable as $$
  select ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- One value read, or the code a call answers, as that person; a refusal as SQLSTATE and message.
create function pg_temp.val(p int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.upd(p int, project text, sets text) returns text language sql as $$
  select coalesce(pg_temp.val(p, format('update public.projects set %s where name = %L returning ''done''', sets, project)), 'nothing');
$$;
create function pg_temp.add(p int, project text, dept text, more jsonb default '{}', steps jsonb default '[]') returns text language sql as $$
  select pg_temp.val(p, format('select public.create_project(%L, %L)',
    jsonb_build_object('name', project, 'department', dept, 'kind', 'campaign', 'owner_id', pg_temp.p(9)) || more, steps));
$$;
create function pg_temp.five() returns jsonb language sql stable as $$
  select jsonb_agg(jsonb_build_object('name', e.v, 'due_on', date '2027-02-01' + least(e.n, 4)::int) order by e.n)
  from public.settings s, jsonb_array_elements_text(s.value) with ordinality e(v, n) where s.key = 'project_steps';
$$;

-- ---------------------------------------------------------------- the five steps
select is((select value from public.settings where key = 'project_steps'),
  '["Research", "Strategy", "Planning", "Execution", "Reporting"]'::jsonb, 'the five steps of Q-33, in order');
select is(pg_temp.val(2, $$ update public.settings set value = '["Research", ""]' where key = 'project_steps' returning 'done' $$),
  '22023: Entry 2: The entry cannot be empty.', 'a step has a name');
select is(pg_temp.val(2, $$ with x as (update public.settings set value = value || '["Review"]' where key = 'project_steps' returning value) select value ->> 5 from x $$),
  'Review', 'the Business Head adds a step');
update public.settings set value = value - 5 where key = 'project_steps';
select is(pg_temp.val(10, $$ select value ->> 0 from public.settings where key = 'project_steps' $$), 'Research', 'the form reads them as anyone');

-- ---------------------------------------------------------------- who is offered New project, and where
create function pg_temp.offered(p int) returns text language sql as $$
  select coalesce(pg_temp.val(p, 'select string_agg(department_code || case when needs_brand then ''*'' else '''' end, '' '' order by department_code) from public.new_project_departments()'), '-');
$$;
create function pg_temp.delivering() returns text[] language sql stable as $$
  select array_agg(d.code order by d.code) from public.departments d join public.business_units u on u.id = d.unit_id
  where u.code in ('agency', 'studio', 'ai_studio', 'tech') and d.active;
$$;
select ok(pg_temp.delivering() @> '{social_media,seo,studio,ai,tech}', 'the fixture has the departments of all four units');
select is(array[pg_temp.offered(1), pg_temp.offered(2), pg_temp.offered(4)],
  array_fill(array_to_string(pg_temp.delivering(), ' '), array[3]), 'the Founder, the Business Head and the Operations Head: every department that delivers work');
select is(pg_temp.offered(3), (select string_agg(d.code, ' ' order by d.code) from public.departments d join public.business_units u on u.id = d.unit_id
  where u.code = 'agency' and d.active), 'the Digital Marketing Head: the Agency');
select is(pg_temp.offered(9), 'social_media', 'a Team Lead: their department');
select is(pg_temp.offered(8), array_to_string(pg_temp.delivering(), '* ') || '*', 'the Account Manager: every one, for a brand of theirs');
select is((select string_agg(pg_temp.offered(n), ' ' order by n) from unnest('{5,6,7,10,11,12,13,14}'::int[]) n), '- - - - - - - -',
  'nobody else: sales, employee, HR, Talent, Finance, Portal Admin');
select is((select count(*)::int from generate_series(1, 14) n, public.departments d
           where d.code = any (string_to_array(replace(replace(pg_temp.offered(n), '*', ''), '-', ''), ' '))
             and pg_temp.val(n, format('select public.can_write_project(null, %L, %L, %L)::text', d.unit_id, d.id, case when n = 8 then pg_temp.b(1) end)) <> 'true'), 0,
  'what is offered is what the database lets them write');
select is(pg_temp.val(8, 'select string_agg(brand_id::text, '','' order by brand_id) from public.new_project_brands()'),
  (select string_agg(id::text, ',' order by id) from public.brands where account_manager_id = pg_temp.p(8) and status <> 'churned'), 'the Account Manager''s brands');
select is(pg_temp.val(1, 'select count(*)::text from public.new_project_brands()'), (select count(*)::text from public.brands where status <> 'churned'), 'the Founder: every brand that has not left');
select is(pg_temp.val(10, 'select count(*)::text from public.new_project_brands()'), '0', 'an employee: none');
set local role anon;
select throws_ok($$ select public.create_project('{}') $$, '42501', null, 'not without signing in');
reset role;

-- ---------------------------------------------------------------- the project with its steps
select matches(pg_temp.add(9, 'PFA one', 'social_media', '{"start_on": "2027-02-01", "target_end_on": "2027-02-05", "description": " Reels "}', pg_temp.five()),
  '^PRJ-[0-9]{4,}$', 'a Social media Team Lead adds a project and hears its code');
select is((select concat_ws(' ', d.code, u.code, p.status, p.brand_id is null, p.start_on, p.target_end_on, p.description)
           from public.projects p join public.departments d on d.id = p.department_id join public.business_units u on u.id = p.unit_id where p.name = 'PFA one'),
  'social_media agency planning t 2027-02-01 2027-02-05 Reels', '... in the department''s unit, at planning');
select is((select string_agg(m.name || ' ' || to_char(m.due_on, 'DD') || ' ' || m.status, ', ' order by m.due_on, m.created_at) from public.milestones m join public.projects p on p.id = m.project_id where p.name = 'PFA one'),
  'Research 02 planned, Strategy 03 planned, Planning 04 planned, Execution 05 planned, Reporting 05 planned', '... with the five steps in order, two on one day included');
select matches(pg_temp.add(9, 'PFA two', 'social_media'), '^PRJ-', 'without the steps');
select is((select count(*)::int from public.milestones m join public.projects p on p.id = m.project_id where p.name = 'PFA two'), 0, '... there are none');
select matches(pg_temp.add(9, 'PFA half', 'social_media', '{}', '[{"name": "Research", "due_on": "2027-02-02"}, {"name": "Strategy"}]'), '^23502', 'a step without a day is refused');
select matches(pg_temp.add(9, 'PFA half', 'social_media', '{}', '[{"name": "Research", "due_on": "2027-02-02"}, {"name": "password: Kiganto@123", "due_on": "2027-02-03"}]'), '^22023: milestones.name', 'so is one that holds a password');
select is((select count(*)::int from public.projects where name = 'PFA half'), 0, '... and the project is not there either');
select matches(pg_temp.add(9, 'PFA many', 'social_media', '{}', (select jsonb_agg(jsonb_build_object('name', 'S', 'due_on', '2027-02-02')) from generate_series(1, 21))), '^22023: projects: the steps', 'not more than 20 steps');
select matches(pg_temp.add(8, 'PFA am', 'seo', jsonb_build_object('brand_id', pg_temp.b(1)), pg_temp.five()), '^PRJ-', 'the Account Manager adds one for their brand in any department, with its steps');

-- ---------------------------------------------------------------- who may not
select matches(pg_temp.add(9, 'PFA no', 'seo'), '^42501: new row violates', 'a Team Lead: not in another department');
select matches(pg_temp.add(8, 'PFA no', 'seo'), '^42501: new row violates', 'the Account Manager: not without a brand');
select matches(pg_temp.add(3, 'PFA no', 'tech'), '^42501: new row violates', 'the Digital Marketing Head: not in Tech');
select is((select string_agg(left(pg_temp.add(n, 'PFA no', 'social_media', jsonb_build_object('brand_id', pg_temp.b(1)), pg_temp.five()), 5), ' ' order by n) from unnest('{5,6,7,10,11,12,13,14}'::int[]) n),
  '42501 42501 42501 42501 42501 42501 42501 42501', 'nor sales, an employee, HR, Talent, Finance or the Portal Admin');
select is((select count(*)::int from public.projects where name = 'PFA no'), 0, '... and none of these is there');
select matches(pg_temp.add(9, 'PFA no', 'nothing'), '^22023: projects.department_id', 'a department that does not exist');

-- ---------------------------------------------------------------- the checks, outside AI and Tech too
select matches(pg_temp.add(9, 'PFA no', 'social_media', '{"status": "proposal_drafting"}'), '^22023: projects: only AI and Tech', 'the proposal stays AI and Tech''s');
select matches(pg_temp.add(9, 'PFA no', 'social_media', '{"start_on": "2027-02-05", "target_end_on": "2027-02-01"}'), '^22023: projects.target_end_on', 'the end is on or after the start');
select matches(pg_temp.add(9, 'PFA no', 'social_media', jsonb_build_object('owner_id', pg_temp.p(11))), '^22023: projects.owner_id', 'HR owns no project');
select matches(pg_temp.upd(9, 'PFA one', $$health = 'red'$$), '^22023: projects.health_reason', 'red needs a reason');
select is(pg_temp.upd(9, 'PFA one', $$health = 'red', health_reason = 'Shoot moved'$$), 'done', '... and is saved with one');
select matches(pg_temp.upd(9, 'PFA one', $$description = 'login: admin / Admin@123'$$), '^22023: projects.description', 'no login in the scope');
select is(array[pg_temp.upd(9, 'PFA one', $$status = 'active'$$), pg_temp.upd(9, 'PFA one', $$status = 'done'$$)], '{done,done}', 'it moves without the steps of AI and Tech');
select is(pg_temp.upd(10, 'PFA one', $$name = 'Mine'$$), 'nothing', 'an employee changes nothing (policy, unchanged)');
update public.projects set start_on = '2027-03-01', target_end_on = '2027-02-01' where name = 'PFA two';
select is(pg_temp.upd(9, 'PFA two', $$status = 'active'$$), 'done', 'one that was loaded with its dates the wrong way round can still move');
select matches(pg_temp.upd(9, 'PFA two', $$start_on = '2027-03-02'$$), '^22023: projects.target_end_on', '... but keeps no new wrong date');
select * from finish();
rollback;

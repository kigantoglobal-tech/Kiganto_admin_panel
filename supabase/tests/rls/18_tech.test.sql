-- P1-T04: AI and Tech module RLS (defects, releases, incidents, evaluations; spec rls note "same as the
-- project"), for the 14 seeded users. The seed has no projects or tech rows: every row is a fictional
-- fixture in a rolled-back transaction, and the expected counts are worked out in the comments.
-- Readers are can_see_project: top; the owner, members and grantees with a project role; delivery
-- brands; work departments and units. Writers are can_work_on_project: the project's writers (BH; the DMH,
-- OH or a TL over its department; the brand's AM) and the people in it (project roles only).
-- Every module test ends with the access rule of P1-T06 round 2: a person whose exit_on (last working day)
-- has passed in IST gets nothing, whatever their status; exit_on today changes nothing; then an exited
-- person gets nothing either.
begin;
select plan(24);

-- ---- sign-in (same harness as P1-T03 10_org .. 14_billing) ---------------------------------------------
-- Each seeded person is linked to a fictional auth user id equal to their person id, inside this
-- transaction. pg_temp.run_as(person, sql) signs in as that person, runs the statement, always rolls it
-- back, and answers with the number of rows it read or changed, or its SQLSTATE (42501 = refused).
-- pg_temp.matrix(sql) does this for the 14 seeded users in the order founder, bh (Business Head), dmh
-- (Digital Marketing Head), oh (Operations Head), hos (Head of Sales), exec (Sales executive), ops (Sales
-- Ops), am (Account Manager), tl (Team Lead, social media), emp (Employee, social media), hr, talent, fin
-- (Finance), admin (Portal Admin).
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

create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(u.id, q), ' | ' order by u.n) from pg_temp.users u;
$$;

-- The same answer v for all 14 users.
create function pg_temp.everyone(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || v, ' | ' order by u.n) from pg_temp.users u;
$$;

-- An expected matrix from 14 answers in user order: pg_temp.want('1 1 0 ...').
create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;

-- Department and unit ids are random: look them up by code (as postgres, before signing in), and put them
-- into the statements as literals with format().
create function pg_temp.dept(c text) returns uuid language sql as $$ select id from public.departments where code = c $$;
create function pg_temp.unit(c text) returns uuid language sql as $$ select id from public.business_units where code = c $$;

-- Every table of the module, read by one signed-in person: 'table n' per table.
create function pg_temp.reads_of(p uuid, ts text[]) returns text[] language sql as $$
  select array_agg(t || ' ' || pg_temp.run_as(p, format('select 1 from public.%I', t)) order by t) from unnest(ts) t;
$$;
create function pg_temp.deletes(ts text[]) returns text[] language sql as $$
  select array_agg(t || ': ' || pg_temp.matrix(format('delete from public.%I', t)) order by t) from unnest(ts) t;
$$;
create function pg_temp.each(ts text[], v text) returns text[] language sql as $$
  select array_agg(t || v order by t) from unnest(ts) t;
$$;

-- exit_on (P1-T06 round 2: access ends at the IST midnight after the last working day, whatever the
-- status). These set the person's exit_on to today + p_off in the company time zone (work.local_date), as
-- postgres, run the reads or the statement as that person, and put exit_on back.
create function pg_temp.reads_on(p uuid, ts text[], p_off int) returns text[] language plpgsql as $$
declare
  v_old date;
  r text[];
begin
  select exit_on into v_old from public.people where id = p;
  update public.people set exit_on = work.local_date(now()) + p_off where id = p;
  r := pg_temp.reads_of(p, ts);
  update public.people set exit_on = v_old where id = p;
  return r;
end $$;
create function pg_temp.run_on(p uuid, p_off int, q text) returns text language plpgsql as $$
declare
  v_old date;
  r text;
begin
  select exit_on into v_old from public.people where id = p;
  update public.people set exit_on = work.local_date(now()) + p_off where id = p;
  r := pg_temp.run_as(p, q);
  update public.people set exit_on = v_old where id = p;
  return r;
end $$;

select is(
  array(select p.role::text from pg_temp.users u join public.people p on p.id = u.id order by u.n),
  '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance,portal_admin}'::text[],
  'the 14 seeded users hold the 14 roles in the order used below');
select is(
  array(select count(*)::int from public.people p join pg_temp.users u on u.id = p.id
        where p.employment_status = 'exited' or p.exit_on is not null),
  '{0}'::int[], 'nobody seeded has exited or has an exit_on (P1-T06 round 2 access rule)');

-- Reach of each seeded user, as P1-T03 round 2 computes it (the counts below are worked out from this):
--   people and line (manager_id): 01 Founder; 02 BH -> 01; 03 DMH -> 02; 04 OH -> 02; 05 HoS -> 02;
--     06 exec, 07 ops, 08 AM -> 05; 09 TL -> 03; 10 emp -> 09; 11 HR -> 02; 12 talent -> 11; 13 fin,
--     14 admin -> 02. in_line_of(x) is true for x and everyone above x.
--   home department: founder, bh, oh management; hos, exec sales; ops sales_ops; am account_management;
--     tl, emp social_media; hr hr; talent talent; fin finance; dmh and admin none.
--   work departments: dmh {social_media, performance_ads, seo, influencer} (home unit agency, which they
--     head); oh {agency, studio, ai_studio, tech} (by role, Q-35); tl {social_media} (home, and they lead it);
--     everyone else none. Led departments count for Team Leads only (round 2), so the Founder,
--     Head of Sales, HR, Talent and Finance, who are named as leads in the seed, get nothing from it.
--   brands (can_see_brand): founder, bh, hos, ops, fin all six; am b1-b6 (its AM; b5 and b6 since
--     P1-T04b, whose seed moved them from the Head of Sales and the DMH, who stay reviewer members);
--     tl b1 b2 b4 b6; emp b1 b2 b6; dmh b6 (members); oh, exec, hr, talent, admin none.
--   delivery brands (02b): am b1-b6; tl b1 b2 b4 b6; emp b1 b2 b6; dmh b6; nobody else.
--   b1 demo-foods, b2 test-threads, b3 sample-skincare, b4 mock-motors, b5 placeholder-fitness,
--   b6 demo-internal-lab. No contracts are seeded, so no brand reach comes from a contract service.

-- =====================================================================================================
-- Fixtures (fictional), inserted as postgres
-- =====================================================================================================
-- TP1: an internal tech tool (unit tech, department tech, no brand), owned by the OH, with the Employee as a
--      member.
-- TP2: a b2 website (unit tech, department tech), owned by the Sales executive (sales_exec is a project
--      role).
insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id) values
  ('18000000-0000-4000-8000-000000000001', 'T04-TP1', null, pg_temp.unit('tech'), pg_temp.dept('tech'),
   'Ops dashboard', 'internal', 'a0000000-0000-4000-8000-000000000004'),
  ('18000000-0000-4000-8000-000000000002', 'T04-TP2', 'b0000000-0000-4000-8000-000000000002', pg_temp.unit('tech'), pg_temp.dept('tech'),
   'Test threads store', 'website', 'a0000000-0000-4000-8000-000000000006');
insert into public.project_members (project_id, person_id) values
  ('18000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010');
insert into public.defects (id, project_id, title, severity, reported_on) values
  ('18100000-0000-4000-8000-000000000001', '18000000-0000-4000-8000-000000000001', 'Chart overflow', 'low', '2026-12-20'),
  ('18100000-0000-4000-8000-000000000002', '18000000-0000-4000-8000-000000000002', 'Checkout 500', 'critical', '2026-12-21');
insert into public.releases (id, project_id, version, released_at) values
  ('18200000-0000-4000-8000-000000000001', '18000000-0000-4000-8000-000000000001', '0.3.0', '2026-12-18 18:00+05:30'),
  ('18200000-0000-4000-8000-000000000002', '18000000-0000-4000-8000-000000000002', '1.0.0', '2026-12-19 18:00+05:30');
insert into public.incidents (id, project_id, severity, started_at, release_id) values
  ('18300000-0000-4000-8000-000000000001', '18000000-0000-4000-8000-000000000001', 'medium', '2026-12-19 09:00+05:30',
   '18200000-0000-4000-8000-000000000001');
insert into public.evaluations (id, project_id, release_id, metric, value) values
  ('18400000-0000-4000-8000-000000000001', '18000000-0000-4000-8000-000000000002', '18200000-0000-4000-8000-000000000002', 'lighthouse', 91);

-- Readers (can_see_project):
--   TP1: founder, bh; oh (owner, and tech is a work department); emp (member).
--   TP2: founder, bh; oh (tech); exec (owner); am (manages b2); tl, emp (b2 is a delivery brand).
-- The Head of Sales reads no project here: a project goes by delivery brands, not by commercial reach.
-- Writers (can_work_on_project = can_edit_project or in the project):
--   TP1: bh; oh (tech department); emp (member).
--   TP2: bh; oh; am (manages b2); exec (owner). The TL and the Employee only read TP2.

-- ---- defects ----------------------------------------------------------------------------------------
select is(pg_temp.matrix('select 1 from public.defects'),
  pg_temp.want('2 2 0 2 0 1 0 1 1 2 0 0 0 0'), 'defects: as the project');
select is(pg_temp.matrix($q$ insert into public.defects (project_id, title, severity, reported_on)
    values ('18000000-0000-4000-8000-000000000001', 'Typo', 'low', '2026-12-22') returning id $q$),
  pg_temp.want('1 1 42501 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501'), 'defects insert (TP1): BH, OH, member Employee (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.defects set status = 'fixed' where id = '18100000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 0 1 0 1 0 1 0 0 0 0 0 0'), 'defects update (TP2): BH, OH, owner exec, AM; the TL and the Employee read only (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.defects set project_id = '18000000-0000-4000-8000-000000000002'
                             where id = '18100000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 42501 0 0 0 0 0 42501 0 0 0 0'),
  'moving a TP1 defect to TP2: refused to all (P4-T08: a defect stays on its project) (P2-T11: the Founder reaches the row now, and the guard refuses)');

-- ---- releases ---------------------------------------------------------------------------------------
select is(pg_temp.matrix('select 1 from public.releases'),
  pg_temp.want('2 2 0 2 0 1 0 1 1 2 0 0 0 0'), 'releases: as the project');
select is(pg_temp.matrix($q$ insert into public.releases (project_id, version, released_at)
    values ('18000000-0000-4000-8000-000000000002', '1.0.1', now()) returning id $q$),
  pg_temp.want('1 1 42501 1 42501 1 42501 1 42501 42501 42501 42501 42501 42501'), 'releases insert (TP2): BH, OH, exec, AM (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.releases set notes = 'Hotfix' where id = '18200000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 1 0 0 0 0 0 1 0 0 0 0'), 'releases update (TP1): BH, OH, Employee (P2-T11: the Founder too)');

-- ---- incidents (I1 on TP1) --------------------------------------------------------------------------
select is(pg_temp.matrix('select 1 from public.incidents'),
  pg_temp.want('1 1 0 1 0 0 0 0 0 1 0 0 0 0'), 'incidents: as TP1');
select is(pg_temp.matrix($q$ insert into public.incidents (project_id, severity, started_at, release_id)
    values ('18000000-0000-4000-8000-000000000001', 'high', now(), '18200000-0000-4000-8000-000000000001') returning id $q$),
  pg_temp.want('1 1 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'), 'incidents insert (TP1, naming its release): BH, OH (P4-T08: the lead side names the release) (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ insert into public.incidents (project_id, severity, started_at)
    values ('18000000-0000-4000-8000-000000000001', 'high', now()) returning id $q$),
  pg_temp.want('1 1 42501 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501'), 'incidents insert (TP1): TP1''s workers (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ insert into public.incidents (project_id, severity, started_at, release_id)
    values ('18000000-0000-4000-8000-000000000001', 'high', now(), '18200000-0000-4000-8000-000000000002') returning id $q$),
  pg_temp.everyone('42501'), 'R2: a TP1 incident naming TP2''s release: refused to all');
select is(pg_temp.matrix($q$ update public.incidents set cause = 'Config' where id = '18300000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 1 0 0 0 0 0 42501 0 0 0 0'), 'incidents cause (TP1): BH, OH (P4-T08: the lead side); the Employee is refused (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.incidents set restored_at = now() where id = '18300000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 1 0 0 0 0 0 1 0 0 0 0'), 'incidents update (TP1): TP1''s workers (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.incidents set release_id = '18200000-0000-4000-8000-000000000002'
                             where id = '18300000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 42501 0 0 0 0 0 42501 0 0 0 0'), 'R2: pointing I1 at TP2''s release: refused (P2-T11: the Founder reaches the row now, and the guard refuses)');

-- ---- evaluations (E1 on TP2) ------------------------------------------------------------------------
select is(pg_temp.matrix('select 1 from public.evaluations'),
  pg_temp.want('1 1 0 1 0 1 0 1 1 1 0 0 0 0'), 'evaluations: as TP2');
select is(pg_temp.matrix($q$ insert into public.evaluations (project_id, release_id, metric, value)
    values ('18000000-0000-4000-8000-000000000002', '18200000-0000-4000-8000-000000000002', 'lcp_ms', 1800) returning id $q$),
  pg_temp.want('1 1 42501 1 42501 1 42501 1 42501 42501 42501 42501 42501 42501'), 'evaluations insert (TP2, its release): TP2''s workers (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ insert into public.evaluations (project_id, release_id, metric, value)
    values ('18000000-0000-4000-8000-000000000002', '18200000-0000-4000-8000-000000000001', 'lcp_ms', 1800) returning id $q$),
  pg_temp.everyone('42501'), 'R2: a TP2 evaluation naming TP1''s release: refused to all');
select is(pg_temp.matrix($q$ update public.evaluations set target = 90 where id = '18400000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 1 0 42501 0 42501 0 0 0 0 0 0'), 'evaluations update (TP2): BH, OH (P4-T08: the lead side corrects a run); the owner and the AM are refused (P2-T11: the Founder too)');

-- =====================================================================================================
create temp table mod (t text) on commit drop;
insert into mod values ('defects'), ('releases'), ('incidents'), ('evaluations');
select is(pg_temp.deletes(array(select t from mod)), pg_temp.each(array(select t from mod), ': ' || pg_temp.everyone('42501')),
  'delete: refused for all 14 on the 4 tech tables (G-02)');

-- exit_on (P1-T06 round 2): access ends at the IST midnight after the last working day, whatever the
-- status. With exit_on today the Employee reads exactly what they read without it; with exit_on yesterday
-- (status unchanged, not exited) current_person_id() is null and they get nothing.
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000010', array(select t from mod), 0),
          pg_temp.reads_of('a0000000-0000-4000-8000-000000000010', array(select t from mod)),
  'exit_on today (IST): the Employee keeps every read until their last working day ends');
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000010', array(select t from mod), -1),
          pg_temp.each(array(select t from mod), ' 0'),
  'exit_on passed, status unchanged: the Employee reads nothing in every tech table');

update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000010';
select is(pg_temp.reads_of('a0000000-0000-4000-8000-000000000010', array(select t from mod)),
  pg_temp.each(array(select t from mod), ' 0'), 'exited Employee: 0 rows in every tech table (they read rows in all 4 before)');

select * from finish();
rollback;

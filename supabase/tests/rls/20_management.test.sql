-- P1-T04: Management module RLS (decisions, kpi_definitions, kpi_targets, kpi_measurements,
-- performance_reviews; docs/04 §3 "Decisions", "KPIs and targets", "Performance reviews"; docs/04 §6),
-- for the 14 seeded users. kpi_definitions is seeded (117 rows, seed/reference.sql); every other row is
-- a fictional fixture in a rolled-back transaction. Expected counts are worked out in the comments.
-- in_line_of(p) is true for p and everyone above p: emp -> tl -> dmh -> bh -> founder; exec -> hos -> bh
-- -> founder; talent -> hr -> bh -> founder.
-- Every module test ends with the access rule of P1-T06 round 2: a person whose exit_on (last working day)
-- has passed in IST gets nothing, whatever their status; exit_on today changes nothing; then an exited
-- person gets nothing either.
begin;
select plan(30);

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
-- Seeded rows
-- =====================================================================================================
select is((select count(*)::int from public.kpi_definitions), 117, 'seed: 117 KPI definitions (seed/reference.sql)');
select is(pg_temp.matrix('select 1 from public.kpi_definitions'), pg_temp.everyone('117'),
  'kpi_definitions: everyone signed in reads all 117');
select is(pg_temp.matrix($q$ insert into public.kpi_definitions (code, name, formula, unit, direction, cadence)
    values ('T04-01', 'x', 'x', 'count', 'up', 'month') $q$),
  pg_temp.everyone('42501'), 'kpi_definitions insert: nobody (spec/kpi_definitions is the source)');
select is(pg_temp.matrix($q$ update public.kpi_definitions set weight = 100 where code = 'FND-01' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 0 0'), 'kpi_definitions update: the Founder and the Business Head');

-- =====================================================================================================
-- Fixtures (fictional), inserted as postgres
-- =====================================================================================================
-- DEC1 raised by the AM on b1; DEC2 raised by HR (not a raiser role: R1); DEC3 raised by the TL.
insert into public.decisions (id, title, owner_id, decider_id, required_by, brand_id) values
  ('20000000-0000-4000-8000-000000000001', 'Pause b1 Google ads?', 'a0000000-0000-4000-8000-000000000008',
   'a0000000-0000-4000-8000-000000000001', '2026-12-28', 'b0000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000002', 'New leave policy', 'a0000000-0000-4000-8000-000000000011',
   'a0000000-0000-4000-8000-000000000002', '2027-01-05', null),
  ('20000000-0000-4000-8000-000000000003', 'Hire a second editor', 'a0000000-0000-4000-8000-000000000009',
   'a0000000-0000-4000-8000-000000000001', '2027-01-10', null);
-- KT1 person (the Employee); KT2 department (social media); KT3 company; KT4 unit (agency).
insert into public.kpi_targets (id, kpi_code, scope_type, scope_id, period_type, target_value, effective_from) values
  ('20100000-0000-4000-8000-000000000001', 'FND-01', 'person', 'a0000000-0000-4000-8000-000000000010', 'month', 10, '2027-01-01'),
  ('20100000-0000-4000-8000-000000000002', 'FND-01', 'department', pg_temp.dept('social_media'), 'week', 20, current_date + 30),
  ('20100000-0000-4000-8000-000000000003', 'FND-01', 'company', null, 'quarter', 30, '2027-01-01'),
  ('20100000-0000-4000-8000-000000000004', 'FND-01', 'unit', pg_temp.unit('agency'), 'month', 40, '2027-01-01');
-- KM1 person (the Employee); KM2 unit (tech).
insert into public.kpi_measurements (id, kpi_code, subject_type, subject_id, period_start, period_end, actual_value) values
  ('20200000-0000-4000-8000-000000000001', 'FND-01', 'person', 'a0000000-0000-4000-8000-000000000010', '2026-11-01', '2026-11-30', 8),
  ('20200000-0000-4000-8000-000000000002', 'FND-01', 'unit', pg_temp.unit('tech'), '2026-11-01', '2026-11-30', 3);
-- PR1 the Employee, reviewer TL, draft. PR2 the Sales executive, reviewer Head of Sales, submitted.
-- PR3 Talent, reviewer HR, acknowledged.
insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on, status) values
  ('20300000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', '2026-H2', 'a0000000-0000-4000-8000-000000000009', '2027-01-15', 'draft'),
  ('20300000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000006', '2026-H2', 'a0000000-0000-4000-8000-000000000005', '2027-01-15', 'submitted'),
  ('20300000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000012', '2026-H2', 'a0000000-0000-4000-8000-000000000011', '2027-01-15', 'acknowledged');

-- =====================================================================================================
-- decisions: the Founder and the BH read all; a raiser (DMH, OH, Head of Sales, AM, TL) reads their own.
-- =====================================================================================================
-- founder 3, bh 3; am DEC1; tl DEC3; HR raised DEC2 but HR is not a raiser role.
select is(pg_temp.matrix('select 1 from public.decisions'),
  pg_temp.want('3 3 0 0 0 0 0 1 1 0 0 0 0 0'), 'decisions: Founder, BH, the raiser (raiser roles)');
select is(pg_temp.matrix($q$ insert into public.decisions (title, owner_id, decider_id, required_by)
    values ('x', public.current_person_id(), 'a0000000-0000-4000-8000-000000000001', '2027-01-31') returning id $q$),
  pg_temp.want('1 1 1 1 1 42501 42501 1 1 42501 42501 42501 42501 42501'), 'decisions insert (own name, no brand): Founder, BH and the raiser roles');
select is(pg_temp.matrix($q$ insert into public.decisions (title, owner_id, decider_id, required_by, brand_id)
    values ('x', public.current_person_id(), 'a0000000-0000-4000-8000-000000000001', '2027-01-31', 'b0000000-0000-4000-8000-000000000005') returning id $q$),
  pg_temp.want('1 1 42501 42501 1 42501 42501 1 42501 42501 42501 42501 42501 42501'),
  'R2: decisions insert on b5: only raisers who read b5 (Founder, BH, Head of Sales, and the AM, b5''s Account Manager since P1-T04b)');
select is(pg_temp.matrix($q$ insert into public.decisions (title, owner_id, decider_id, required_by)
    values ('x', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000001', '2027-01-31') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'),
  'decisions insert naming the TL as raiser: the Founder, the BH, the TL');
select is(pg_temp.matrix($q$ update public.decisions set context = 'More data' where id = '20000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 1 0 0 0 0 0 0'), 'decisions update (DEC1): Founder, BH, the raiser AM');
select is(pg_temp.matrix($q$ update public.decisions set owner_id = 'a0000000-0000-4000-8000-000000000009'
                             where id = '20000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 42501 0 0 0 0 0 0'), 'decisions: nobody hands DEC1 to someone else (owner_id is the system''s: frozen for the Founder and the BH too since P1-T04b)');

-- =====================================================================================================
-- kpi_targets
-- =====================================================================================================
-- KT1 (person emp): top, hr; emp and their line (tl, dmh, bh, founder). KT2 (social media): top, hr;
-- dmh, tl (work department). KT3 (company): top, hr. KT4 (unit agency): top, hr; dmh (work unit).
select is(pg_temp.matrix('select 1 from public.kpi_targets'),
  pg_temp.want('4 4 3 2 0 0 0 0 2 1 4 0 0 0'), 'kpi_targets: own, line, overseen departments and units; top and HR all (Q-35: the Operations Head too)');
-- (P4-T04: a target set in the panel is for the KPI's own period, here the week.)
select is(pg_temp.matrix($q$ insert into public.kpi_targets (kpi_code, scope_type, scope_id, period_type, target_value, effective_from)
    values ('FND-01', 'person', 'a0000000-0000-4000-8000-000000000010', 'week', 12, current_date + 60) returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'),
  'kpi_targets insert (the Employee): Founder, BH, the TL above them');
select is(pg_temp.matrix($q$ insert into public.kpi_targets (kpi_code, scope_type, scope_id, period_type, target_value, effective_from)
    values ('FND-01', 'person', 'a0000000-0000-4000-8000-000000000009', 'week', 12, current_date + 60) returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'),
  'kpi_targets insert (the TL): Founder, BH; a TL does not set their own target');
select is(pg_temp.matrix($q$ update public.kpi_targets set target_value = 25 where id = '20100000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 1 0 0 0 0 0'), 'kpi_targets update (social media): Founder, BH, TL');
select is(pg_temp.matrix(format($q$ update public.kpi_targets set scope_id = %L where id = '20100000-0000-4000-8000-000000000002' $q$,
    pg_temp.dept('sales'))),
  pg_temp.want('1 1 0 0 0 0 0 0 42501 0 0 0 0 0'), 'R2: moving KT2 to sales: refused to the TL');

-- ---- kpi_measurements (engine-written) --------------------------------------------------------------
-- KM1 (person emp): top, hr, emp, tl, dmh. KM2 (unit tech): top, hr, oh (work unit).
select is(pg_temp.matrix('select 1 from public.kpi_measurements'),
  pg_temp.want('2 2 1 1 0 0 0 0 1 1 2 0 0 0'), 'kpi_measurements: as kpi_targets');
select is(pg_temp.matrix($q$ insert into public.kpi_measurements (kpi_code, subject_type, subject_id, period_start, period_end)
    values ('FND-01', 'person', public.current_person_id(), '2026-12-01', '2026-12-31') $q$),
  pg_temp.everyone('42501'), 'kpi_measurements insert: the KPI engine only');
select is(pg_temp.matrix('update public.kpi_measurements set actual_value = 0'), pg_temp.everyone('42501'), 'kpi_measurements update: nobody (no UPDATE grant since P1-T07 round 2, security M-1: refused, not 0 rows)');

-- =====================================================================================================
-- performance_reviews (docs/04 §6)
-- =====================================================================================================
-- PR1 (emp, draft): top, hr; tl (reviewer, line); dmh (line). Not emp: still a draft.
-- PR2 (exec, submitted): top, hr; hos (reviewer, line); exec (submitted).
-- PR3 (talent, acknowledged): top, hr (reviewer and line); talent.
select is(pg_temp.matrix('select 1 from public.performance_reviews'),
  pg_temp.want('3 3 1 0 1 1 0 0 1 0 3 1 0 0'), 'performance_reviews: docs/04 §6 audience');
select is(pg_temp.matrix($q$ insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on)
    values ('a0000000-0000-4000-8000-000000000010', '2027-H1', 'a0000000-0000-4000-8000-000000000009', '2027-07-15') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501'), 'performance_reviews insert: HR (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.performance_reviews set score = 4 where id = '20300000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 1 0 1 0 0 0'), 'performance_reviews update (PR1): HR and the reviewer TL (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.performance_reviews set status = 'acknowledged' where id = '20300000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('42501 42501 0 0 42501 1 0 0 0 0 42501 0 0 0'),
  'performance_reviews update (PR2, submitted): only the employee acknowledges; not the reviewer (P1-T04m R2-M2), nor HR (round 2, M-3) (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(pg_temp.matrix($q$ update public.performance_reviews set status = 'draft' where id = '20300000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('42501 42501 0 0 42501 42501 0 0 0 0 42501 0 0 0'),
  'R2: a shared review does not go back to draft: not by the employee, HR (M-3) or, since P4-T05, the reviewer (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(pg_temp.matrix($q$ update public.performance_reviews set reviewer_id = 'a0000000-0000-4000-8000-000000000003'
                             where id = '20300000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 42501 0 1 0 0 0'), 'R2: only HR changes the reviewer (P2-T11: the Founder and the Business Head too)');

-- =====================================================================================================
create temp table mod (t text) on commit drop;
insert into mod values ('decisions'), ('kpi_definitions'), ('kpi_targets'), ('kpi_measurements'), ('performance_reviews');
select is(pg_temp.deletes(array(select t from mod)), pg_temp.each(array(select t from mod), ': ' || pg_temp.everyone('42501')),
  'delete: refused for all 14 on the 5 management tables (G-02)');

-- exit_on (P1-T06 round 2): access ends at the IST midnight after the last working day, whatever the
-- status. With exit_on today the Business Head reads exactly what they read without it; with exit_on yesterday
-- (status unchanged, not exited) current_person_id() is null and they get nothing.
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000002', array(select t from mod), 0),
          pg_temp.reads_of('a0000000-0000-4000-8000-000000000002', array(select t from mod)),
  'exit_on today (IST): the Business Head keeps every read until their last working day ends');
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000002', array(select t from mod), -1),
          pg_temp.each(array(select t from mod), ' 0'),
  'exit_on passed, status unchanged: the Business Head reads nothing in every management table');

-- The Business Head reads rows in all five; once exited, nothing.
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000002';
select is(pg_temp.reads_of('a0000000-0000-4000-8000-000000000002', array(select t from mod)),
  pg_temp.each(array(select t from mod), ' 0'), 'exited Business Head: 0 rows in every management table');

select * from finish();
rollback;

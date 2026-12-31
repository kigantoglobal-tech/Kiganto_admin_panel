-- P1-T04: Work module RLS for the 14 seeded users (docs/04 §3 "Tasks and projects", "Daily updates",
-- "Weekly summaries"; spec rls notes):
--   projects, project_members, milestones, tasks, task_events, task_templates, blockers, handoffs,
--   reviews, daily_updates, daily_update_items, department_summaries, meetings, meeting_participants
-- Fictional rows only, inside a rolled-back transaction. The seed has the 40 tasks KG-1001 .. KG-1040 and
-- nothing else in these tables. Every expected count is worked out by hand from seed.sql and the fixtures
-- below; the reasoning is in the comment above each assertion.
-- The counts assume the P1-T03 round 2 helpers (led reach for Team Leads only, unit heads for the DMH and
-- the OH only, manages_brand for Account Managers only).
-- Also: no AM powers on b6 for the DMH (manages_brand needs the AM role), and delegated reach only when
-- a delegation's covers include approvals (P1-T03 round 2).
-- Every module test ends with the access rule of P1-T06 round 2: a person whose exit_on (last working day)
-- has passed in IST gets nothing, whatever their status; exit_on today changes nothing; then an exited
-- person gets nothing either.
begin;
select plan(78);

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
select is((select count(*)::int from public.tasks), 40, 'seed: 40 tasks (KG-1001 .. KG-1040)');

-- tasks (can_see_task_row), counted task by task from seed.sql (brand, department, assigner -> assignee,
-- reviewer):
--   founder, bh: all 40 (top).
--   dmh 16: assigner of 9-13 and assignee of 26-28 (8 tasks). The line of the TL and the Employee adds
--     1-8. Work departments (social media 1-13, performance ads 26-27, influencer 28) and b6 (7, 13) add
--     none.
--   oh 17: the departments of the four units (Q-35): social media 1-13, performance ads 26-27, influencer 28, and 37 (studio),
--     of which they are the assignee.
--   hos 14: assigner of 14-25 and assignee of 29-30. Their line (exec, ops, AM) adds nothing new. They have
--     no work departments and no delivery brands (a reviewer member of b5, not its AM).
--   exec 4: assignee of 19-22.  ops 3: assignee of 23-25.
--   am 21: assignee of 14-18, plus delivery brands b1 (1 2 6 8 12 16 36), b2 (3 4 5 15 18 28), b3 (11 14),
--     b4 (10 17 26), b5 (30) and b6 (7 13): {1-8, 10-18, 26, 28, 30, 36}.
--   tl 20: 1-13 (assigner, reviewer, assignee, social media), plus delivery brands: 15 16 17 18 26 28 36.
--   emp 15: assignee of 1-8, plus delivery brands b1 b2 b6: 12 13 15 16 18 28 36.
--   hr 4: assignee of 31-32, assigner and reviewer of 33-34.  talent 2: 33-34.  fin 2: 35-36.
--   admin 1: 40.
select is(pg_temp.matrix('select 1 from public.tasks'),
  pg_temp.want('40 40 16 17 14 4 3 21 20 15 4 2 2 1'),
  'tasks: reads of the 40 seeded tasks (counted in the comment above) (Q-35: the Operations Head too)');

-- =====================================================================================================
-- Fixtures (fictional), inserted as postgres
-- =====================================================================================================
-- P1 demo-foods retainer: agency, social media, owner the TL.
-- P2 internal tech tool: tech, tech, owner the OH, with the Employee as a member (PM1).
-- P3 internal studio series: studio, studio, owner HR, with the Portal Admin as a member (PM2). HR and the
--    Portal Admin are not project roles, so neither gets P3 from those columns (R1).
insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id) values
  ('15000000-0000-4000-8000-000000000001', 'T04-P1', 'b0000000-0000-4000-8000-000000000001',
   pg_temp.unit('agency'), pg_temp.dept('social_media'), 'Demo foods retainer', 'retainer_delivery',
   'a0000000-0000-4000-8000-000000000009'),
  ('15000000-0000-4000-8000-000000000002', 'T04-P2', null, pg_temp.unit('tech'), pg_temp.dept('tech'),
   'Internal tool', 'internal', 'a0000000-0000-4000-8000-000000000004'),
  ('15000000-0000-4000-8000-000000000003', 'T04-P3', null, pg_temp.unit('studio'), pg_temp.dept('studio'),
   'Studio series', 'shoot_series', 'a0000000-0000-4000-8000-000000000011');
insert into public.project_members (id, project_id, person_id, role) values
  ('15100000-0000-4000-8000-000000000001', '15000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000010', 'developer'),
  ('15100000-0000-4000-8000-000000000002', '15000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000014', 'helper');
insert into public.milestones (id, project_id, name, due_on) values
  ('15200000-0000-4000-8000-000000000001', '15000000-0000-4000-8000-000000000001', 'December calendar', '2026-12-31'),
  ('15200000-0000-4000-8000-000000000002', '15000000-0000-4000-8000-000000000002', 'Beta', '2027-01-15');
insert into public.task_events (id, task_id, actor_id, kind, note) values
  ('15300000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'note', 'Brief shared');
insert into public.task_templates (id, name, department_id, items) values
  ('15400000-0000-4000-8000-000000000001', 'Weekly calendar', pg_temp.dept('social_media'), '["plan", "post"]'),
  ('15400000-0000-4000-8000-000000000002', 'Company onboarding', null, '["read handbook"]');
-- B1 is on task 1 (b1), raised by the Employee and owned by the TL. B2 is on P2, raised by the OH. B3 is
-- on b6 only, raised by the DMH.
insert into public.blockers (id, task_id, project_id, brand_id, raised_by, owner_id, impact) values
  ('15500000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', null, 'b0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'Waiting for product photos'),
  ('15500000-0000-4000-8000-000000000002', null, '15000000-0000-4000-8000-000000000002', null,
   'a0000000-0000-4000-8000-000000000004', null, 'API key pending'),
  ('15500000-0000-4000-8000-000000000003', null, null, 'b0000000-0000-4000-8000-000000000006',
   'a0000000-0000-4000-8000-000000000003', null, 'Brand guide missing');
insert into public.handoffs (id, from_department_id, to_department_id, task_id, brand_id, requested_by, due_on) values
  ('15600000-0000-4000-8000-000000000001', pg_temp.dept('social_media'), pg_temp.dept('studio'),
   'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', '2026-12-28');
insert into public.reviews (id, record_type, record_id, reviewer_id, decision, note) values
  ('15700000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'approved', 'Good');
insert into public.daily_updates (id, person_id, work_date, completed, submitted_at, is_late) values
  ('15800000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', '2026-12-21', 'Posted two reels', now(), false),
  ('15800000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000009', '2026-12-21', 'Reviewed the calendar', now(), false),
  ('15800000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000005', '2026-12-21', 'Pipeline review', now(), true),
  ('15800000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000006', '2026-12-21', 'Three calls', now(), false);
insert into public.daily_update_items (id, daily_update_id, task_id, brand_id, hours) values
  ('15810000-0000-4000-8000-000000000001', '15800000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
   'b0000000-0000-4000-8000-000000000001', 3);
insert into public.department_summaries (id, department_id, week_start, submitted_by, deliverables) values
  ('15900000-0000-4000-8000-000000000001', pg_temp.dept('social_media'), '2026-12-14', 'a0000000-0000-4000-8000-000000000009', 'Calendars out'),
  ('15900000-0000-4000-8000-000000000002', pg_temp.dept('sales'), '2026-12-14', 'a0000000-0000-4000-8000-000000000005', 'Two proposals');
-- MT1 is a client call on b1, organised by the AM, with the TL and one external guest. MT2 is an internal
-- meeting organised by HR, with Talent.
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, brand_id) values
  ('15a00000-0000-4000-8000-000000000001', 'client_call', 'Demo foods monthly', '2026-12-23 10:00+05:30', '2026-12-23 11:00+05:30',
   'a0000000-0000-4000-8000-000000000008', 'b0000000-0000-4000-8000-000000000001'),
  ('15a00000-0000-4000-8000-000000000002', 'internal', 'Hiring sync', '2026-12-23 12:00+05:30', '2026-12-23 12:30+05:30',
   'a0000000-0000-4000-8000-000000000011', null);
insert into public.meeting_participants (id, meeting_id, person_id, external_email) values
  ('15b00000-0000-4000-8000-000000000001', '15a00000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', null),
  ('15b00000-0000-4000-8000-000000000002', '15a00000-0000-4000-8000-000000000001', null, 'guest.one@kigantoglobal.test'),
  ('15b00000-0000-4000-8000-000000000003', '15a00000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000012', null);

-- =====================================================================================================
-- projects
-- =====================================================================================================
-- P1: top; dmh (social media is a work department); am, tl, emp (b1 is a delivery brand; tl owns it).
-- P2: top; oh (owner, and tech is a work department); emp (member). P3: top; oh (studio).
select is(pg_temp.matrix('select 1 from public.projects'),
  pg_temp.want('3 3 1 3 0 0 0 1 1 2 0 0 0 0'),
  'projects: reads (the HR owner and the Portal Admin member of P3 get nothing: not project roles, R1) (Q-35: the Operations Head too)');
-- A b1 project in social media: the BH; the AM (manages b1); the TL (work department and delivery brand).
-- The DMH oversees social media, but b1 is not one of their delivery brands in the seed (no contracts),
-- so the AND of R2 refuses them. The Founder only reads (§3 R).
select is(pg_temp.matrix(format($q$ insert into public.projects (code, brand_id, unit_id, department_id, name, kind, owner_id)
    values ('T04-PX', 'b0000000-0000-4000-8000-000000000001', %L, %L, 'New', 'campaign', 'a0000000-0000-4000-8000-000000000009')
    returning id $q$, pg_temp.unit('agency'), pg_temp.dept('social_media'))),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 1 1 42501 42501 42501 42501 42501'),
  'projects insert (b1, social media): Business Head, the AM, the Team Lead (P2-T11: the Founder too)');
select is(pg_temp.matrix(format($q$ insert into public.projects (code, brand_id, unit_id, department_id, name, kind, owner_id)
    values ('T04-PY', null, %L, %L, 'Internal', 'internal', 'a0000000-0000-4000-8000-000000000003') returning id $q$,
    pg_temp.unit('agency'), pg_temp.dept('social_media'))),
  pg_temp.want('1 1 1 1 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'),
  'projects insert (no brand, social media): Business Head, DMH, Team Lead (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.matrix(format($q$ insert into public.projects (code, brand_id, unit_id, department_id, name, kind, owner_id)
    values ('T04-PZ', null, %L, %L, 'Mismatch', 'internal', 'a0000000-0000-4000-8000-000000000003') returning id $q$,
    pg_temp.unit('tech'), pg_temp.dept('social_media'))),
  pg_temp.everyone('42501'),
  'R2: projects insert with a department outside its unit: refused to all, the Business Head included');
select is(pg_temp.matrix($q$ update public.projects set name = 'Renamed' where id = '15000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 1 0 0 0 1 1 0 0 0 0 0'),
  'projects update (P1): Business Head, DMH (brand unchanged), AM, TL; the Employee reads it but cannot write (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.projects set brand_id = 'b0000000-0000-4000-8000-000000000005'
                             where id = '15000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 42501 42501 0 0 0 1 42501 0 0 0 0 0'),
  'R2: moving P1 to a brand the writer does not reach (b5): only the Business Head, and the AM, who manages b5 since P1-T04b (the seed named the Head of Sales) (P2-T11: the Founder too) (Q-35: the Operations Head too)');

-- ---- project_members (as the project) -------------------------------------------------------------
-- PM1 (P2): top, oh, emp. PM2 (P3): top, oh.
select is(pg_temp.matrix('select 1 from public.project_members'),
  pg_temp.want('2 2 0 2 0 0 0 0 0 1 0 0 0 0'), 'project_members: reads as their project');
select is(pg_temp.matrix($q$ insert into public.project_members (project_id, person_id)
    values ('15000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000006') returning id $q$),
  pg_temp.want('1 1 1 1 42501 42501 42501 1 1 42501 42501 42501 42501 42501'),
  'project_members insert (P1): the project''s writers (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.project_members set role = 'lead' where id = '15100000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 1 0 0 0 0 0 0 0 0 0 0'),
  'project_members update (P2): Business Head, OH (tech is a work department); the member cannot (P2-T11: the Founder too)');

-- ---- milestones -----------------------------------------------------------------------------------
-- M1 (P1): top, dmh, am, tl, emp. M2 (P2): top, oh, emp.
select is(pg_temp.matrix('select 1 from public.milestones'),
  pg_temp.want('2 2 1 2 0 0 0 1 1 2 0 0 0 0'), 'milestones: reads as their project (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.milestones (project_id, name, due_on)
    values ('15000000-0000-4000-8000-000000000001', 'January', '2027-01-31') returning id $q$),
  pg_temp.want('1 1 1 1 42501 42501 42501 1 1 42501 42501 42501 42501 42501'),
  'milestones insert (P1): the project''s writers (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.milestones set name = 'Beta 2' where id = '15200000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 0 1 0 0 0 0 0 42501 0 0 0 0'),
  'milestones update (P2): Business Head, OH; the member Employee moves it along but does not rename it (P4-T08) (P2-T11: the Founder too)');

-- =====================================================================================================
-- tasks: writes (the reads are above)
-- =====================================================================================================
-- A b1 social media task for the Employee, assigned by the caller: the BH; the AM (b1); the TL (work
-- department, delivery brand); the Employee (a task for themself, in their home department, on a delivery
-- brand).
select is(pg_temp.matrix(format($q$ insert into public.tasks (key, title, due_at, brand_id, unit_id, department_id, assigned_by, assignee_id)
    values ('T04-K1', 'Post', now() + interval '3 days', 'b0000000-0000-4000-8000-000000000001', %L, %L, public.current_person_id(),
            'a0000000-0000-4000-8000-000000000010') returning id $q$, pg_temp.unit('agency'), pg_temp.dept('social_media'))),
  pg_temp.want('1 1 42501 42501 1 42501 42501 1 1 1 42501 42501 42501 42501'),
  'tasks insert (b1, social media, for the Employee): BH, AM, TL, the Employee (P2-T11: the Founder too; Q-50: the Head of Sales, for anybody)');
-- Everyone with task access may create a task for themself in their home department (docs/02 F8). The DMH
-- and the Portal Admin have no home department in the seed (open question). P1-T14 round 2 (QA decision 2,
-- docs/04 §3): the Founder reads tasks only, and HR, Talent and Finance have no task access, so their
-- self-tasks are refused by private.work_tasks_flow. Round 2b (decision D9 (a)): only the roles docs/04 §3
-- gives W file tasks, so Sales exec and Sales Ops are refused too (the Head of Sales files since Q-50).
select is(pg_temp.matrix($q$ insert into public.tasks (key, title, due_at, department_id, assigned_by, assignee_id)
    values ('T04-K2', 'Own task', now() + interval '3 days', (select p.department_id from public.people p where p.id = public.current_person_id()),
            public.current_person_id(), public.current_person_id()) returning id $q$),
  pg_temp.want('1 1 42501 1 1 42501 42501 1 1 1 42501 42501 42501 42501'),
  'tasks insert (a task for oneself, own department): the docs/04 §3 writers with a home department (round 2b: Sales exec and Sales Ops file none) (P2-T11: the Founder too; Q-50: the Head of Sales)');
select is(pg_temp.matrix($q$ insert into public.tasks (key, title, due_at, department_id, assigned_by, assignee_id)
    values ('T04-K3', 'Forged', now() + interval '3 days', (select p.department_id from public.people p where p.id = public.current_person_id()),
            'a0000000-0000-4000-8000-000000000002', public.current_person_id()) returning id $q$),
  pg_temp.want('42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'),
  'tasks insert naming someone else as assigner: refused (only the Business Head, who is that assigner)');
select is(pg_temp.matrix(format($q$ insert into public.tasks (key, title, due_at, brand_id, project_id, unit_id, department_id, assigned_by, assignee_id)
    values ('T04-K4', 'Wrong brand', now() + interval '3 days', 'b0000000-0000-4000-8000-000000000002', '15000000-0000-4000-8000-000000000001', %L, %L,
            public.current_person_id(), 'a0000000-0000-4000-8000-000000000010') returning id $q$,
    pg_temp.unit('agency'), pg_temp.dept('social_media'))),
  pg_temp.everyone('42501'),
  'R2: a b2 task under P1 (a b1 project): refused to all');
select is(pg_temp.matrix(format($q$ insert into public.tasks (key, title, due_at, brand_id, project_id, milestone_id, unit_id, department_id, assigned_by, assignee_id)
    values ('T04-K5', 'Wrong milestone', now() + interval '3 days', 'b0000000-0000-4000-8000-000000000001', '15000000-0000-4000-8000-000000000001',
            '15200000-0000-4000-8000-000000000002', %L, %L, public.current_person_id(), 'a0000000-0000-4000-8000-000000000010')
    returning id $q$, pg_temp.unit('agency'), pg_temp.dept('social_media'))),
  pg_temp.everyone('42501'),
  'R2: a P1 task on a milestone of P2: refused to all');
select is(pg_temp.matrix(format($q$ insert into public.tasks (key, title, due_at, unit_id, department_id, assigned_by, assignee_id)
    values ('T04-K6', 'Wrong unit', now() + interval '3 days', %L, %L, public.current_person_id(), public.current_person_id()) returning id $q$,
    pg_temp.unit('tech'), pg_temp.dept('social_media'))),
  pg_temp.everyone('42501'),
  'R2: a social media task in the tech unit: refused to all');
select is(pg_temp.matrix(format($q$ insert into public.tasks (key, title, due_at, brand_id, project_id, unit_id, department_id, assigned_by, assignee_id)
    values ('T04-K7', 'Right brand', now() + interval '3 days', 'b0000000-0000-4000-8000-000000000001', '15000000-0000-4000-8000-000000000001', %L, %L,
            public.current_person_id(), 'a0000000-0000-4000-8000-000000000010') returning id $q$,
    pg_temp.unit('agency'), pg_temp.dept('social_media'))),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 1 1 1 42501 42501 42501 42501'),
  'control: a b1 task under P1: BH, AM, TL, the Employee (P2-T11: the Founder too)');
-- P1-T03 round 2 (security H1): manages_brand needs the account_manager role. The DMH is a b6 member,
-- not an Account Manager, so they get no AM powers on b6: a b6 task in account management (outside the
-- DMH's work departments) is the Business Head's, and since P1-T04b also the AM's, b6's Account Manager
-- (the seed named the DMH until then; in round 1 the DMH passed here as b6's AM).
select is(pg_temp.matrix(format($q$ insert into public.tasks (key, title, due_at, brand_id, unit_id, department_id, assigned_by, assignee_id)
    values ('T04-K8', 'Lab account review', now() + interval '3 days', 'b0000000-0000-4000-8000-000000000006', %L, %L, public.current_person_id(),
            'a0000000-0000-4000-8000-000000000003') returning id $q$, pg_temp.unit('shared'), pg_temp.dept('account_management'))),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501 42501'),
  'round 2: no AM powers on b6 for the DMH: only the Business Head, and the AM, b6''s Account Manager since P1-T04b (the seed named the DMH) (P2-T11: the Founder too)');
-- Task 1 (b1, social media, TL -> Employee, reviewer TL). Writers: the BH, the DMH (social media), the AM
-- (b1), the TL, and the Employee (assignee). The Founder reads it but does not write.
select is(pg_temp.matrix($q$ update public.tasks set title = 'Post three reels' where id = 'd0000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 1 0 0 0 1 1 1 0 0 0 0'),
  'tasks update (task 1, scope unchanged): BH, DMH, AM, TL, the assignee (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.tasks set brand_id = 'b0000000-0000-4000-8000-000000000002'
                             where id = 'd0000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 42501 42501 0 0 0 1 1 42501 0 0 0 0'),
  'R2: moving task 1 to b2: BH, AM (b2 is theirs), TL (delivery brand); refused to the DMH and the assignee (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.tasks set assignee_id = 'a0000000-0000-4000-8000-000000000012'
                             where id = 'd0000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 1 0 0 0 1 1 42501 0 0 0 0'),
  'R2: handing task 1 to someone else: the scope writers; the assignee cannot (P2-T11: the Founder too) (Q-35: the Operations Head too)');

-- ---- task_events (as the task; append-only) -------------------------------------------------------
-- Task 1 readers: founder, bh, dmh (line, social media), am (b1), tl, emp.
select is(pg_temp.matrix('select 1 from public.task_events'),
  pg_temp.want('1 1 1 1 0 0 0 1 1 1 0 0 0 0'), 'task_events: reads as task 1 (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.task_events (task_id, actor_id, kind, note)
    values ('d0000000-0000-4000-8000-000000000001', public.current_person_id(), 'note', 'Seen') returning id $q$),
  pg_temp.want('1 1 1 1 42501 42501 42501 1 1 1 42501 42501 42501 42501'),
  'task_events insert: in one''s own name, by those who can update the task (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.task_events set note = 'Edited' where id = '15300000-0000-4000-8000-000000000001' $q$),
  pg_temp.everyone('42501'), 'task_events update: nobody edits history (no UPDATE grant since P1-T07 round 2, security M-1: refused, not 0 rows)');

-- ---- task_templates ---------------------------------------------------------------------------------
-- TT1 (social media): top, dmh (work department), tl, emp (home). TT2 (company-wide): everyone.
select is(pg_temp.matrix('select 1 from public.task_templates'),
  pg_temp.want('2 2 2 2 1 1 1 1 2 2 1 1 1 1'), 'task_templates: department reads; the company-wide template for all (Q-35: the Operations Head too)');
select is(pg_temp.matrix(format($q$ insert into public.task_templates (name, department_id, items) values ('New', %L, '[]') returning id $q$,
    pg_temp.dept('social_media'))),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'),
  'task_templates insert (social media): the Team Lead and the Business Head (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.task_templates set active = false where id = '15400000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 1 0 0 0 0 0'), 'task_templates update (social media): TL, Business Head (P2-T11: the Founder too)');

-- ---- blockers ---------------------------------------------------------------------------------------
-- B1 (task 1): the readers of task 1, plus the raiser emp and the owner tl. B2 (P2): the readers of P2
-- (top, oh, emp); raiser oh. B3 (b6 only): the delivery readers of b6 (founder, bh, hos; the AM, b6's
-- AM since P1-T04b; dmh, tl and emp as members); raiser dmh.
select is(pg_temp.matrix('select 1 from public.blockers'),
  pg_temp.want('3 3 2 2 1 0 0 2 2 3 0 0 0 0'), 'blockers: reads as the task, project or brand (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.blockers (task_id, brand_id, raised_by, impact)
    values ('d0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', public.current_person_id(), 'x') returning id $q$),
  pg_temp.want('1 1 1 1 42501 42501 42501 1 1 1 42501 42501 42501 42501'),
  'blockers insert (task 1): its readers, in their own name (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.blockers (task_id, brand_id, raised_by, impact)
    values ('d0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', public.current_person_id(), 'x') returning id $q$),
  pg_temp.everyone('42501'), 'R2: a blocker on task 1 (b1) naming b2: refused to all');
select is(pg_temp.matrix($q$ insert into public.blockers (task_id, brand_id, raised_by, impact)
    values ('d0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'x') returning id $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501'),
  'blockers insert raised in the Employee''s name: only the Employee');
select is(pg_temp.matrix($q$ update public.blockers set next_action = 'Chase' where id = '15500000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 1 0 0 0 1 1 1 0 0 0 0'),
  'blockers update (B1): the raiser, the owner and the task''s writers (P2-T11: the Founder too) (Q-35: the Operations Head too)');

-- ---- handoffs ---------------------------------------------------------------------------------------
-- H1, social media -> studio, requested by the TL. Readers: top and the OH; dmh (the TL's line, social
-- media); tl; emp (home social media). Nobody reaches studio as a member in the seed.
select is(pg_temp.matrix('select 1 from public.handoffs'),
  pg_temp.want('1 1 1 1 0 0 0 0 1 1 0 0 0 0'), 'handoffs: reads');
select is(pg_temp.matrix(format($q$ insert into public.handoffs (from_department_id, to_department_id, task_id, brand_id, requested_by, due_on)
    values (%L, %L, 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', public.current_person_id(), '2026-12-30')
    returning id $q$, pg_temp.dept('social_media'), pg_temp.dept('studio'))),
  pg_temp.want('1 1 1 1 42501 42501 42501 42501 1 1 42501 42501 42501 42501'),
  'handoffs insert (from social media, on task 1): BH; DMH, TL, Employee (from-department mine, task readable), and since Q-35 the OH (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.handoffs set due_on = '2026-12-31' where id = '15600000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 1 0 0 0 0 1 0 0 0 0 0'), 'handoffs update (H1): BH, the requester (TL), DMH, and since Q-35 the OH, who is on both sides; the receiving side alone never moves the agreed date (P1-T04b, P1-T04m security L-4) (P2-T11: the Founder too)');
select is(pg_temp.matrix(format($q$ update public.handoffs set from_department_id = %L where id = '15600000-0000-4000-8000-000000000001' $q$,
    pg_temp.dept('account_management'))),
  pg_temp.want('1 1 42501 1 0 0 0 0 42501 0 0 0 0 0'),
  'R2: changing H1''s departments: only BH and OH (P2-T11: the Founder too)');

-- ---- reviews ----------------------------------------------------------------------------------------
select is(pg_temp.matrix('select 1 from public.reviews'),
  pg_temp.want('1 1 1 1 0 0 0 1 1 1 0 0 0 0'), 'reviews: as task 1 (can_see_record, as the caller) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.reviews (record_type, record_id, round, reviewer_id, decision)
    values ('task', 'd0000000-0000-4000-8000-000000000001', 2, public.current_person_id(), 'changes_requested') returning id $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'),
  'reviews insert (task 1): nobody by hand; a task review is written by the status move (P1-T14, 06_triggers_work)');
select is(pg_temp.matrix($q$ update public.reviews set note = 'Better' where id = '15700000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 0 0 0 0 0'), 'reviews update: a task review is never edited, the reviewer included (P1-T14)');

-- ---- daily_updates and items ------------------------------------------------------------------------
-- DU1 emp, DU2 tl, DU3 hos, DU4 exec. Rows: top 4; dmh 2 (tl, emp); hos 2 (self, exec); exec 1; tl 2;
-- emp 1; hr 4 (status only).
select is(pg_temp.matrix('select 1 from public.daily_updates'),
  pg_temp.want('4 4 2 0 2 1 0 0 2 1 4 0 0 0'), 'daily_updates: rows');
select is(pg_temp.matrix('select completed from public.daily_updates'),
  pg_temp.everyone('42501'), 'daily_updates: content columns are not selectable on the table (docs/04 §6)');
select is(pg_temp.matrix('select 1 from public.daily_updates_public where completed is not null'),
  pg_temp.want('4 4 2 0 2 1 0 0 2 1 0 0 0 0'), 'daily_updates_public: content for the author, their line and top; not HR');
select is(pg_temp.matrix('select 1 from public.daily_update_status'),
  pg_temp.want('4 4 2 0 2 1 0 0 2 1 4 0 0 0'), 'daily_update_status: who submitted; rows as the table');
select is(pg_temp.matrix($q$ insert into public.daily_updates (person_id, work_date, completed)
    values (public.current_person_id(), '2026-12-22', 'x') returning id $q$),
  replace(pg_temp.everyone('1'), 'admin 1', 'admin 42501'), 'daily_updates insert: everyone writes their own but the Portal Admin, who has none (docs/04 §3)');
select is(pg_temp.matrix($q$ insert into public.daily_updates (person_id, work_date, completed)
    values ('a0000000-0000-4000-8000-000000000010', '2026-12-22', 'x') returning id $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501'),
  'daily_updates insert for the Employee: only the Employee');
select is(pg_temp.matrix($q$ update public.daily_updates set completed = 'y' where id = '15800000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), 'daily_updates update (DU1): the author only');
select is(pg_temp.matrix('select 1 from public.daily_update_items'),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0'), 'daily_update_items: as the update''s content (the Employee''s line, top)');
select is(pg_temp.matrix($q$ insert into public.daily_update_items (daily_update_id, task_id, brand_id, hours)
    values ('15800000-0000-4000-8000-000000000001', null, 'b0000000-0000-4000-8000-000000000001', 1) returning id $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501'),
  'daily_update_items insert: the author');
select is(pg_temp.matrix($q$ insert into public.daily_update_items (daily_update_id, task_id, brand_id, hours)
    values ('15800000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000003', 1) returning id $q$),
  pg_temp.everyone('42501'), 'R2: a line on task 1 (b1) naming b3, which is not the Employee''s: refused to all');
select is(pg_temp.matrix($q$ update public.daily_update_items set hours = 2 where id = '15810000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), 'daily_update_items update: the author');

-- ---- department_summaries ---------------------------------------------------------------------------
-- DS1 social media: top, dmh, tl. DS2 sales: top, hos (home).
select is(pg_temp.matrix('select 1 from public.department_summaries'),
  pg_temp.want('2 2 1 1 1 0 0 0 1 0 0 0 0 0'), 'department_summaries: §3 Weekly summaries (Q-35: the Operations Head too)');
select is(pg_temp.matrix(format($q$ insert into public.department_summaries (department_id, week_start, submitted_by)
    values (%L, '2026-12-21', public.current_person_id()) returning id $q$, pg_temp.dept('social_media'))),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'),
  'department_summaries insert (social media): its Team Lead (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.department_summaries set deliverables = 'More' where id = '15900000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 0 1 0 0 0 0 0'), 'department_summaries update: its Team Lead (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');

-- ---- meetings and participants ----------------------------------------------------------------------
-- MT1 (client call, organised by the AM): top; am; hos (client call, and the AM's line); tl
-- (participant); dmh (the TL's line). MT2 (internal, organised by HR): top; hr; talent (participant).
select is(pg_temp.matrix('select 1 from public.meetings'),
  pg_temp.want('2 2 1 0 1 0 0 1 1 0 1 1 0 0'), 'meetings: reads');
select is(pg_temp.matrix($q$ insert into public.meetings (kind, title, starts_at, ends_at, organizer_id)
    values ('internal', 'Sync', now(), now() + interval '30 minutes', public.current_person_id()) returning id $q$),
  pg_temp.everyone('1'), 'meetings insert: everyone organises in their own name');
select is(pg_temp.matrix($q$ insert into public.meetings (kind, title, starts_at, ends_at, organizer_id, brand_id, project_id)
    values ('internal', 'Sync', now(), now() + interval '30 minutes', public.current_person_id(),
            'b0000000-0000-4000-8000-000000000001', '15000000-0000-4000-8000-000000000001') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 1 1 1 42501 42501 42501 42501'),
  'meetings insert on b1 and P1: those who read both');
select is(pg_temp.matrix($q$ insert into public.meetings (kind, title, starts_at, ends_at, organizer_id, brand_id, project_id)
    values ('internal', 'Sync', now(), now() + interval '30 minutes', public.current_person_id(),
            'b0000000-0000-4000-8000-000000000002', '15000000-0000-4000-8000-000000000001') returning id $q$),
  pg_temp.everyone('42501'), 'R2: a meeting on b2 linked to P1 (a b1 project): refused to all');
select is(pg_temp.matrix($q$ update public.meetings set title = 'Moved' where id = '15a00000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 0 0 0 0 0 0 1 0 0 0 0 0 0'), 'meetings update: the organiser');
select is(pg_temp.matrix('select 1 from public.meeting_participants'),
  pg_temp.want('3 3 2 0 2 0 0 2 2 0 1 1 0 0'), 'meeting_participants: as the meeting');
select is(pg_temp.matrix('select external_email from public.meeting_participants'),
  pg_temp.everyone('42501'), 'meeting_participants: external_email is not selectable on the table (pii)');
select is(pg_temp.matrix('select 1 from public.meeting_participants_public where external_email is not null'),
  pg_temp.want('1 1 0 0 1 0 0 1 1 0 0 0 0 0'),
  'meeting_participants_public: the guest email for top, the organiser, the Head of Sales (client call) and participants; not the DMH');
select is(pg_temp.matrix($q$ insert into public.meeting_participants (meeting_id, person_id)
    values ('15a00000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010') returning id $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501 42501'),
  'meeting_participants insert: the organiser');
select is(pg_temp.matrix($q$ update public.meeting_participants set required = false where id = '15b00000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 0 0 0 0 0 0 1 0 0 0 0 0 0'), 'meeting_participants update: the organiser');

-- =====================================================================================================
-- Delegated reach (P1-T03 round 2): a delegation passes on the delegator's led department only when its
-- covers include approvals, and only while it runs (dated in IST). DL1 runs from the TL (Team Lead and
-- lead of social media) to Talent (the OH oversees social media by role, Q-35). With covers {remarks, alerts} Talent
-- still reads only tasks 33 and 34. With {approvals}, social media becomes one of Talent's work departments and they also
-- read its 13 tasks (KG-1001 .. KG-1013): 15. Once DL1 has ended, 2 again. Fixture written as postgres (delegations are
-- P1-T03's; HR no longer writes them).
-- =====================================================================================================
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('15c00000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000012',
   work.local_date(now()) - 1, work.local_date(now()) + 30, '{remarks,alerts}');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000012', 'select 1 from public.tasks'), '2',
  'delegation without approvals: Talent still reads 2 tasks');
update public.delegations set covers = '{approvals}' where id = '15c00000-0000-4000-8000-000000000001';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000012', 'select 1 from public.tasks'), '15',
  'delegation with approvals: Talent also reads the 13 social media tasks');
update public.delegations set ends_on = work.local_date(now()) - 1 where id = '15c00000-0000-4000-8000-000000000001';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000012', 'select 1 from public.tasks'), '2',
  'an ended delegation passes on nothing');

-- =====================================================================================================
-- No deletes; an exited person gets nothing
-- =====================================================================================================
create temp table mod (t text) on commit drop;
insert into mod values ('projects'), ('project_members'), ('milestones'), ('tasks'), ('task_events'), ('task_templates'),
  ('blockers'), ('handoffs'), ('reviews'), ('daily_updates'), ('daily_update_items'), ('department_summaries'),
  ('meetings'), ('meeting_participants');
select is(pg_temp.deletes(array(select t from mod)), pg_temp.each(array(select t from mod), ': ' || pg_temp.everyone('42501')),
  'delete: refused for all 14 on the 14 work tables (G-02)');

-- exit_on (P1-T06 round 2): access ends at the IST midnight after the last working day, whatever the
-- status. With exit_on today the Team Lead reads exactly what they read without it; with exit_on yesterday
-- (status unchanged, not exited) current_person_id() is null and they get nothing.
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000009', array(select t from mod) || array['daily_updates_public', 'daily_update_status', 'meeting_participants_public'], 0),
          pg_temp.reads_of('a0000000-0000-4000-8000-000000000009', array(select t from mod) || array['daily_updates_public', 'daily_update_status', 'meeting_participants_public']),
  'exit_on today (IST): the Team Lead keeps every read until their last working day ends');
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000009', array(select t from mod) || array['daily_updates_public', 'daily_update_status', 'meeting_participants_public'], -1),
          pg_temp.each(array(select t from mod) || array['daily_updates_public', 'daily_update_status', 'meeting_participants_public'], ' 0'),
  'exit_on passed, status unchanged: the Team Lead reads nothing in every work table and view');
select is(pg_temp.run_on('a0000000-0000-4000-8000-000000000009', -1,
    $q$ insert into public.daily_updates (person_id, work_date) values ('a0000000-0000-4000-8000-000000000009', '2026-12-22') $q$),
  '42501', 'exit_on passed: the Team Lead cannot write their own daily update');

-- The Team Lead reads rows in 13 of the 14 work tables above (not project_members). Once exited, they read
-- nothing at all (docs/04 §8 item 7).
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000009';
select is(pg_temp.reads_of('a0000000-0000-4000-8000-000000000009',
            array(select t from mod) || array['daily_updates_public', 'daily_update_status', 'meeting_participants_public']),
  pg_temp.each(array(select t from mod) || array['daily_updates_public', 'daily_update_status', 'meeting_participants_public'], ' 0'),
  'exited Team Lead: 0 rows in every work table and view');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ insert into public.daily_updates (person_id, work_date) values ('a0000000-0000-4000-8000-000000000009', '2026-12-22') $q$),
  '42501', 'exited Team Lead: cannot write their own daily update');

select * from finish();
rollback;

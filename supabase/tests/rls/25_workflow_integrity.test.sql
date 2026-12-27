-- P1-T04m: workflow integrity. The P1-T04 security review round 2 (orchestration/reports/
-- P1-T04-security.md, "## Round 2") replayed as tests, with the legitimate flows beside each attack.
--   R2-M1  the assignee cancels their own (overdue) task;
--   R2-L1  a task names a reviewer the assignee chose (a proxy who then approves);
--   R2-M2  performance reviews inserted or moved to acknowledged without the person reviewed, HR taking
--          the reviewer's place, KPI snapshot, due date and completion time rewritten after submission;
--   R2-L2  handoffs marked done by the requester, re-pointed and accepted in one write, accepted by the
--          requester's delegate.
-- Round 2 (orchestration/reports/P1-T04m-security.md), in its own section before the shape checks:
--   M-1    the assignee's approvals delegate cancels, approves, reviews and re-dates the assignee's task
--          (a Team Lead's, the DMH's and the OH's delegations), and the delegate's legitimate cover;
--   due_at the assignee moves the due date; the approvers do;
--   L-3    status moves per actor (approved back to submitted, back to draft, out of closed), closed_at and
--          reviewed_at written by hand; the legitimate flow (work, changes, approval, close);
--   L-2    accepted_at backdated on accept and later, accepted_by claimed; the receiving unit accepts and
--          completes;
--   R2-L5  a remarks or alerts delegation no longer stops a receiver (REST 89); an approvals one does.
-- The race of L-3 (two sessions) is shown in the build report, not here. Control for round 2: with 03c as
-- at a0b301d (round 1) 44 of the 74 round 2 assertions fail (every attack above, the flipped remarks-only
-- case, the two guard shape checks and the person-less caller's cancel); the legitimate flows and controls
-- pass on both.
-- The fixtures are fictional, inserted as postgres in this rolled-back transaction. Control: on P1-T04
-- without 03c_workflow_integrity (supabase db reset --last 1) 46 of the 80 tests fail: every round 2
-- attack case (the attack succeeds there) and the three shape checks of 03c's new objects. The
-- legitimate flows and the cases marked "unchanged" pass on both. The rules chosen where the docs are
-- silent are in the migration's header.
begin;
select plan(159);

-- ---- sign-in (the harness of 24_security_r2) -----------------------------------------------------------
-- Each seeded person is linked to a fictional auth user id equal to their person id. pg_temp.run_as(person,
-- sql) signs in as that person, runs the statement, always rolls it back, and answers with the number of
-- rows it read or changed, or its SQLSTATE (42501 = refused). pg_temp.keep_as keeps the effect (inside this
-- transaction), as a REST call would. pg_temp.matrix(sql) runs it for the 14 seeded users in the order
-- founder, bh, dmh, oh, hos, exec, ops, am, tl, emp, hr, talent, fin, admin.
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

create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(u.id, q), ' | ' order by u.n) from pg_temp.users u;
$$;

-- The same statement by one actor, once for each of the 14 users put into it as %L (a reviewer to name).
create function pg_temp.naming(actor uuid, q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(actor, format(q, u.id)), ' | ' order by u.n) from pg_temp.users u;
$$;

create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;

create function pg_temp.dept(c text) returns uuid language sql as $$ select id from public.departments where code = c $$;

select is(
  array(select p.role::text from pg_temp.users u join public.people p on p.id = u.id order by u.n),
  '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance,portal_admin}'::text[],
  'the 14 seeded users hold the 14 roles in the order used below');

-- Line (manager_id): 02 BH -> 01 Founder; 03 DMH, 04 OH, 05 HoS, 11 HR, 13 fin, 14 admin -> 02;
-- 06 exec, 07 ops, 08 AM -> 05; 09 TL -> 03; 10 emp -> 09; 12 talent -> 11. The TL leads social media;
-- the DMH heads the Agency unit (social media, performance ads, SEO, influencer); the OH is granted the
-- Studio and Tech units. b1 (demo-foods) has the AM as account manager.

-- =====================================================================================================
-- Fixtures (fictional), inserted as postgres
-- =====================================================================================================
-- tl2: a second Team Lead, who leads performance ads and reports to the DMH (the reviewer's fixture).
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, auth_user_id)
select 'a0000000-0000-4000-8000-000000000015', 'second.lead@kigantoglobal.test', 'Second Lead', 'team_lead', d.unit_id, d.id,
       'a0000000-0000-4000-8000-000000000003', 'active', 'a0000000-0000-4000-8000-000000000015'
from public.departments d where d.code = 'performance_ads';
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000015' where code = 'performance_ads';

-- Tasks in social media (the reviewer's SEC-3, SEC-4 and SEC-1, without a brand):
--   T1 the Employee's, assigned and reviewed by the TL, due two days ago, in progress (SEC-3);
--   T2 the Employee's, assigned and reviewed by the TL, submitted (SEC-4);
--   T3 the TL's own, assigned and reviewed by the DMH, due two days ago, in progress (SEC-1).
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at, status)
select v.id::uuid, v.k, v.t, d.id, d.unit_id, v.ab::uuid, v.asg::uuid, v.rv::uuid, now() - interval '2 days', v.st::public.task_status
from (values
  ('25e10000-0000-4000-8000-000000000001', 'W25-T1', 'Employee overdue task', 'a0000000-0000-4000-8000-000000000009',
   'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'in_progress'),
  ('25e10000-0000-4000-8000-000000000002', 'W25-T2', 'Employee submitted task', 'a0000000-0000-4000-8000-000000000009',
   'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'submitted'),
  ('25e10000-0000-4000-8000-000000000003', 'W25-T3', 'TL own task', 'a0000000-0000-4000-8000-000000000003',
   'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000003', 'in_progress')
) v(id, k, t, ab, asg, rv, st), public.departments d where d.code = 'social_media';

-- Performance reviews: P1 the Employee, reviewer TL, draft; P2 the Employee, reviewer TL, submitted with
-- a KPI snapshot; P3 Talent, reviewer HR (Talent's manager), draft.
insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on, kpi_snapshot, score, strengths, status, completed_at) values
  ('25e30000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', '2026-H1', 'a0000000-0000-4000-8000-000000000009',
   '2027-06-30', null, 2.0, 'W25-P1', 'draft', null),
  ('25e30000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000010', '2026-H2', 'a0000000-0000-4000-8000-000000000009',
   '2026-12-31', '{"EMP-01": 50}', 3.0, 'W25-P2', 'submitted', now() - interval '1 day'),
  ('25e30000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000012', '2026-H1', 'a0000000-0000-4000-8000-000000000011',
   '2027-06-30', null, null, 'W25-P3', 'draft', null);

-- Handoffs, all requested by the TL from social media: HA and HB to performance ads (received by tl2,
-- the DMH and the BH), HC inside social media (the reviewer's G16), HD to performance ads, already
-- accepted by tl2.
insert into public.handoffs (id, from_department_id, to_department_id, brand_id, requested_by, due_on, status, accepted_by, accepted_at)
select v.id::uuid, f.id, t.id, 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', current_date + 3,
       v.st::public.handoff_status, v.ab::uuid, v.aat::timestamptz
from (values
  ('25e20000-0000-4000-8000-000000000001', 'performance_ads', 'requested', null, null),
  ('25e20000-0000-4000-8000-000000000002', 'performance_ads', 'requested', null, null),
  ('25e20000-0000-4000-8000-000000000003', 'social_media', 'requested', null, null),
  ('25e20000-0000-4000-8000-000000000004', 'performance_ads', 'accepted', 'a0000000-0000-4000-8000-000000000015', '2026-12-20 10:00+05:30')
) v(id, to_code, st, ab, aat)
join public.departments t on t.code = v.to_code
join public.departments f on f.code = 'social_media';

-- =====================================================================================================
-- R2-M1: tasks. The assignee never cancels their own task (stored or new assignee, whatever other branch
-- they pass), nor brings a cancelled task back. Those who may approve the task cancel it: its scope
-- writers and its reviewer.
-- =====================================================================================================
-- T1's writers: the BH, the DMH (social media), the TL (assigner, reviewer, lead); the assignee is refused.
select is(pg_temp.matrix($q$ update public.tasks set status = 'cancelled', cancelled_reason = 'not needed'
                             where id = '25e10000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 1 0 0 0 0 1 42501 0 0 0 0'),
  'R2-M1 (E03): T1 cancelled by those who may approve it (BH, DMH, TL); never by its assignee (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ with up as (
          insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, due_at)
          select '25e10000-0000-4000-8000-000000000001', 'W25-X', 'x', d.id, public.current_person_id(), public.current_person_id(), now()
          from public.departments d where d.code = 'social_media'
          on conflict (id) do update set status = 'cancelled', cancelled_reason = 'not needed'
          returning id, status)
        select 1 from up where id <> '25e10000-0000-4000-8000-000000000001' and status <> 'cancelled' $q$),
  '1', 'R2-M1: nor through an upsert (P1-T14 round 2b, security N-1: the sent id is replaced, so the upsert files a new self-task under another id and never reaches T1; was 42501. Re-check 2: the row written is checked, so an upsert that cancelled T1 gives 0)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at, status, cancelled_reason)
        select 'W25-S1', 'x', d.id, d.unit_id, public.current_person_id(), public.current_person_id(), now() + interval '1 day', 'cancelled', 'x'
        from public.departments d where d.code = 'social_media' $q$),
  '42501', 'R2-M1 (E11): nobody files their own task already cancelled');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'not needed' where id = '25e10000-0000-4000-8000-000000000003' $q$),
  '42501', 'R2-M1: the TL cannot cancel T3, assigned to them, although they lead its department');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'merged into the plan' where id = '25e10000-0000-4000-8000-000000000003' $q$),
  '1', 'R2-M1 control: the DMH (T3''s assigner and reviewer) cancels it');
-- The overdue and KPI effect, kept in the transaction as the reviewer's REST step was. task_overdue (spec
-- alert_rules.json) counts a task whose due_at has passed and whose status is not approved, closed or
-- cancelled; EMP-01 and TL-02 count the tasks due. On P1-T04 the Employee's cancel took T1 out of both.
create function pg_temp.overdue_t1() returns int language sql as $$
  select count(*)::int from public.tasks t
  where t.id = '25e10000-0000-4000-8000-000000000001' and t.due_at < now() and t.status not in ('approved', 'closed', 'cancelled');
$$;
select is(pg_temp.overdue_t1(), 1, 'R2-M1 before: T1 counts as overdue for the Employee (task_overdue condition)');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'not needed' where id = '25e10000-0000-4000-8000-000000000001' $q$),
  '42501', 'R2-M1 (REST 70): the Employee''s cancel of T1 is refused');
select is(pg_temp.overdue_t1(), 1, 'R2-M1 after the attempt: T1 is still overdue (the alert and EMP-01 still count it)');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'Client paused the brief' where id = '25e10000-0000-4000-8000-000000000001' $q$),
  '1', 'R2-M1 legitimate flow: the TL cancels T1, with a reason');
select is(pg_temp.overdue_t1(), 0, 'R2-M1: the TL''s decision takes T1 out of the overdue count');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set status = 'in_progress' where id = '25e10000-0000-4000-8000-000000000001' $q$),
  '42501', 'R2-M1: the assignee cannot bring the cancelled T1 back either');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set deliverable_url = 'https://drive.example/w25' where id = '25e10000-0000-4000-8000-000000000002' $q$),
  '1', 'R2-M1 control: the assignee still works their own task (T2) without a status change');

-- =====================================================================================================
-- R2-L1: a task's reviewer is someone docs/04 §3 lets approve the assignee's tasks: the Business Head, a
-- DMH, OH or Team Lead above the assignee, the Team Lead who leads the task's department, or the brand's
-- AM. Never the assignee; nobody names an arbitrary person.
-- P1-T14 round 2c (coordinator, D13): the Founder is never a task's reviewer; 06_triggers_work refuses it
-- with 22023 before this RLS check (42501) is reached, so the Founder's column reads 22023 below.
-- =====================================================================================================
-- The Employee files a task for themself in social media (no brand), naming each user as reviewer in turn.
select is(pg_temp.naming('a0000000-0000-4000-8000-000000000010',
    $q$ insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at, status)
        select 'W25-S2', 'x', d.id, d.unit_id, public.current_person_id(), public.current_person_id(), %L, now() + interval '1 day', 'assigned'
        from public.departments d where d.code = 'social_media' $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'),
  'R2-L1 (E17a, REST b16): an own task names as reviewer only the BH, the DMH or the TL (above the Employee); not the Sales executive or anyone else (P2-T11: the Founder too)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at)
        select 'W25-S3', 'x', d.id, d.unit_id, public.current_person_id(), public.current_person_id(),
               'a0000000-0000-4000-8000-000000000015', now() + interval '1 day'
        from public.departments d where d.code = 'social_media' $q$),
  '42501', 'R2-L1: nor tl2, a Team Lead who neither leads social media nor is above the Employee');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ insert into public.tasks (key, title, brand_id, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at)
        select 'W25-S4', 'x', 'b0000000-0000-4000-8000-000000000001', d.id, d.unit_id, public.current_person_id(), public.current_person_id(),
               'a0000000-0000-4000-8000-000000000008', now() + interval '1 day'
        from public.departments d where d.code = 'social_media' $q$),
  '1', 'R2-L1 control: on b1 the Employee may name b1''s Account Manager');
-- The AM files a b1 task for the Employee, naming each user as reviewer.
select is(pg_temp.naming('a0000000-0000-4000-8000-000000000008',
    $q$ insert into public.tasks (key, title, brand_id, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at)
        select 'W25-A1', 'x', 'b0000000-0000-4000-8000-000000000001', d.id, d.unit_id, public.current_person_id(),
               'a0000000-0000-4000-8000-000000000010', %L, now() + interval '1 day'
        from public.departments d where d.code = 'social_media' $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 1 1 42501 42501 42501 42501 42501'),
  'R2-L1: the AM''s b1 task for the Employee names the BH, the DMH, the AM (b1) or the TL; nobody else (P2-T11: the Founder too)');
-- The TL changes T2's reviewer to each user (the TL writes T2 as its department''s Team Lead).
select is(pg_temp.naming('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set reviewer_id = %L where id = '25e10000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'),
  'R2-L1: a writer changing T2''s reviewer names only someone who may approve the Employee''s tasks; never the Employee (P2-T11: the Founder too)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000002',
    $q$ update public.tasks set reviewer_id = 'a0000000-0000-4000-8000-000000000013' where id = '25e10000-0000-4000-8000-000000000002' $q$),
  '42501', 'R2-L1: the Business Head cannot name Finance either (nobody names an arbitrary person)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000002',
    $q$ update public.tasks set assignee_id = 'a0000000-0000-4000-8000-000000000009' where id = '25e10000-0000-4000-8000-000000000002' $q$),
  '42501', 'R2-L1: handing T2 to its reviewer (the TL) would make them review their own work: refused');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000002',
    $q$ update public.tasks set assignee_id = 'a0000000-0000-4000-8000-000000000009', reviewer_id = 'a0000000-0000-4000-8000-000000000003'
        where id = '25e10000-0000-4000-8000-000000000002' $q$),
  '1', 'R2-L1 control: the BH hands T2 to the TL with the DMH (above the TL) as reviewer');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set reviewer_id = 'a0000000-0000-4000-8000-000000000003' where id = '25e10000-0000-4000-8000-000000000002' $q$),
  '42501', 'R2-L1 (E08, unchanged): the assignee never changes the reviewer of an existing task');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'approved', approved_at = now(), first_pass = true where id = '25e10000-0000-4000-8000-000000000002' $q$),
  '1', 'R2-L1 control (E14): the TL, T2''s reviewer, approves it');

-- =====================================================================================================
-- R2-M2: performance reviews (docs/04 §6, docs/02 F19)
-- =====================================================================================================
-- Insert: HR, only as a draft that is not completed, with a reviewer who may review the person.
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on, score, status)
        values ('a0000000-0000-4000-8000-000000000010', '2025-Q2', 'a0000000-0000-4000-8000-000000000009', current_date, 4.0, 'acknowledged') $q$),
  '42501', 'R2-M2 (H25, REST b22): HR cannot insert a review already acknowledged');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on, score, status)
        values ('a0000000-0000-4000-8000-000000000010', '2025-Q2', 'a0000000-0000-4000-8000-000000000009', current_date, 4.0, 'submitted') $q$),
  '42501', 'R2-M2: nor one already submitted');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on, completed_at)
        values ('a0000000-0000-4000-8000-000000000010', '2025-Q2', 'a0000000-0000-4000-8000-000000000009', current_date, now()) $q$),
  '42501', 'R2-M2: nor a draft that already has a completion time');
-- HR prepares the Employee's review, naming each user as reviewer: only someone above the Employee in a
-- role that writes reviews (the DMH, the TL). Not HR itself (H28), not the BH or the Founder (R only).
select is(pg_temp.naming('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on)
        values ('a0000000-0000-4000-8000-000000000010', '2025-Q2', %L, '2027-06-30') $q$),
  pg_temp.want('1 1 1 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'),
  'R2-M2: the Employee''s review names the DMH or the TL as reviewer; never HR, an outsider or the person (P2-T11: the Founder and the Business Head too)');
-- Talent reports to HR: there docs/04 makes HR the reviewer, and HR may name itself.
select is(pg_temp.naming('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on)
        values ('a0000000-0000-4000-8000-000000000012', '2025-Q2', %L, '2027-06-30') $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501'),
  'R2-M2: Talent''s review names HR, Talent''s manager; nobody else (P2-T11: the Founder and the Business Head too)');
-- Status: nobody but the person reviewed reaches acknowledged, and only from submitted.
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set status = 'acknowledged' where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '42501', 'R2-M2 (H26, REST b23): HR cannot move the draft P1 straight to acknowledged');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.performance_reviews set status = 'acknowledged' where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '42501', 'R2-M2 (H27): nor the stored reviewer (TL)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set reviewer_id = public.current_person_id(), status = 'submitted'
        where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '42501', 'R2-M2 (H28a): HR cannot name itself reviewer of the Employee''s draft and submit it');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set reviewer_id = public.current_person_id() where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '42501', 'R2-M2: nor name itself reviewer alone');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set status = 'submitted' where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '42501', 'R2-M2: HR cannot submit P1 in the reviewer''s place');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set reviewer_id = 'a0000000-0000-4000-8000-000000000002' where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '1', 'P2-T11: HR may name the Business Head as the reviewer (R only before)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set reviewer_id = 'a0000000-0000-4000-8000-000000000003', due_on = '2027-07-15'
        where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '1', 'R2-M2 control: before submission HR moves P1 to the DMH and changes its due date');
-- After submission (P2): kpi_snapshot, due_on and completed_at are frozen for everyone.
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set kpi_snapshot = '{"EMP-01": 5}' where id = '25e30000-0000-4000-8000-000000000002' $q$),
  '42501', 'R2-M2 (H17, REST 93): HR cannot rewrite the KPI snapshot of the submitted P2');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set due_on = due_on + 60, completed_at = now() - interval '90 days'
        where id = '25e30000-0000-4000-8000-000000000002' $q$),
  '42501', 'R2-M2 (H18, REST b26): nor its due date and completion time');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.performance_reviews set kpi_snapshot = '{"EMP-01": 95}' where id = '25e30000-0000-4000-8000-000000000002' $q$),
  '42501', 'R2-M2: nor does the stored reviewer change the KPI snapshot after submission');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.performance_reviews set due_on = '2027-01-31' where id = '25e30000-0000-4000-8000-000000000002' $q$),
  '42501', 'R2-M2: nor its due date');
-- Round 3 (QA D-1): completed_at alone, so the due_on and KPI snapshot freezes cannot be what refuses it.
-- Control: the same statement on the draft P1 is allowed, for HR and for the stored reviewer (TL).
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set completed_at = now() - interval '90 days' where id = '25e30000-0000-4000-8000-000000000002' $q$),
  '42501', 'R2-M2 (QA D-1): HR cannot change only the completion time of the submitted P2');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.performance_reviews set completed_at = now() - interval '90 days' where id = '25e30000-0000-4000-8000-000000000002' $q$),
  '42501', 'R2-M2 (QA D-1): nor does the stored reviewer (TL)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set completed_at = now() - interval '90 days' where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '42501', 'R2-M2 (QA D-1, P1-T04b): on the draft P1 HR may not type the completion time either (the database writes it at submission)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.performance_reviews set completed_at = now() - interval '90 days' where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '42501', 'R2-M2 (QA D-1, P1-T04b): nor may its stored reviewer (TL)');
select is(pg_temp.matrix($q$ update public.performance_reviews set status = 'acknowledged' where id = '25e30000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 0 42501 1 42501 0 0 0'),
  'R2-M2: P2 is acknowledged only by the Employee; not by its reviewer or HR (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.performance_reviews set score = 3.5, improvements = 'W25 note' where id = '25e30000-0000-4000-8000-000000000002' $q$),
  '42501', 'R2-M2 (P4-T05): after submission the stored reviewer does not change the score and comments: a correction is a new version');
-- The legitimate flow, kept: the reviewer drafts and submits, the person reviewed acknowledges. P1 still
-- has the TL as its reviewer (every run_as above was rolled back).
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.performance_reviews set score = 4.0, strengths = 'W25 strengths', improvements = 'W25 improvements'
        where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '1', 'R2-M2 flow: the reviewer (TL) drafts P1');
select is(pg_temp.val_as('a0000000-0000-4000-8000-000000000010',
    $q$ select count(*)::text from public.performance_reviews where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '0', 'R2-M2 flow: the Employee does not see the draft');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.performance_reviews set status = 'submitted', completed_at = now() where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '1', 'R2-M2 flow: the reviewer submits P1');
select is(pg_temp.val_as('a0000000-0000-4000-8000-000000000010',
    $q$ select count(*)::text from public.performance_reviews where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '1', 'R2-M2 flow: the Employee sees it once submitted');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.performance_reviews set status = 'acknowledged' where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '1', 'R2-M2 flow: the Employee acknowledges P1');
select is((select status::text || ' ' || score from public.performance_reviews where id = '25e30000-0000-4000-8000-000000000001'),
  'acknowledged 4.0', 'R2-M2 flow: P1 is acknowledged with the reviewer''s score');
-- An acknowledged review is final: nobody changes what the person acknowledged.
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.performance_reviews set score = 1.0 where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '42501', 'R2-M2: after acknowledgement the reviewer cannot change the score');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.performance_reviews set status = 'draft' where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '42501', 'R2-M2: nor take it back to draft');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set due_on = '2027-12-31' where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '42501', 'R2-M2: nor does HR change its due date');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.performance_reviews set status = 'submitted' where id = '25e30000-0000-4000-8000-000000000001' $q$),
  '42501', 'R2-M2: nor does the Employee take the acknowledgement back');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set score = 3.0, status = 'submitted' where id = '25e30000-0000-4000-8000-000000000003' $q$),
  '1', 'R2-M2 control: HR, the stored reviewer of its report Talent, scores and submits P3');

-- =====================================================================================================
-- R2-L2: handoffs (docs/02 F9). Status changes and accepted_by or accepted_at are the receiving side's,
-- decided on the stored to-department, never the requester's or the requester's delegate's; requested ->
-- accepted | declined, accepted -> done; departments change only while requested, never with an accept.
-- =====================================================================================================
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.handoffs set status = 'done', notes_complete = true where id = '25e20000-0000-4000-8000-000000000002' $q$),
  '42501', 'R2-L2 (G05, REST b21): the requester (TL) cannot mark HB done straight from requested');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.handoffs set status = 'done', notes_complete = true where id = '25e20000-0000-4000-8000-000000000004' $q$),
  '42501', 'R2-L2: nor mark the accepted HD done');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.handoffs set status = 'declined' where id = '25e20000-0000-4000-8000-000000000002' $q$),
  '42501', 'R2-L2 (G04, unchanged): nor decline its own request');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'done', notes_complete = true where id = '25e20000-0000-4000-8000-000000000002' $q$),
  '42501', 'R2-L2: done comes only after acceptance, even for the receiving Team Lead (tl2)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000004',
    format($q$ update public.handoffs set to_department_id = %L, status = 'accepted', accepted_by = public.current_person_id()
               where id = '25e20000-0000-4000-8000-000000000002' $q$, pg_temp.dept('studio'))),
  '42501', 'R2-L2 (G11): the OH cannot re-point HB to Studio and accept it in the same write');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000002',
    format($q$ update public.handoffs set to_department_id = %L, status = 'accepted', accepted_by = public.current_person_id(), accepted_at = now()
               where id = '25e20000-0000-4000-8000-000000000002' $q$, pg_temp.dept('seo'))),
  '42501', 'R2-L2: nor the Business Head (re-point and accept in one write)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000004',
    format($q$ update public.handoffs set to_department_id = %L where id = '25e20000-0000-4000-8000-000000000002' $q$, pg_temp.dept('studio'))),
  '1', 'R2-L2 control: the OH re-points the requested HB on its own (Q-35)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000004',
    format($q$ update public.handoffs set to_department_id = %L where id = '25e20000-0000-4000-8000-000000000004' $q$, pg_temp.dept('studio'))),
  '42501', 'R2-L2: an accepted handoff (HD) is not moved to a department that never took it');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'requested', accepted_by = null, accepted_at = null where id = '25e20000-0000-4000-8000-000000000004' $q$),
  '42501', 'R2-L2: the status moves only requested -> accepted or declined, accepted -> done (HD is not sent back)');
-- Who accepts HB: the receiving side (BH, the DMH and, since Q-35, the OH over performance ads); not the
-- requester (TL). tl2, who leads performance ads, below.
select is(pg_temp.matrix($q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id(), accepted_at = now()
                             where id = '25e20000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 1 1 0 0 0 0 42501 0 0 0 0 0'), 'R2-L2: HB accepted by its receiving side only (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.handoffs set status = 'done', notes_complete = true
                             where id = '25e20000-0000-4000-8000-000000000004' $q$),
  pg_temp.want('1 1 1 1 0 0 0 0 42501 0 0 0 0 0'),
  'R2-L2: the accepted HD is recorded done by its receiving side only; not the requester (TL) (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'declined', decline_reason = 'No capacity this week'
        where id = '25e20000-0000-4000-8000-000000000002' $q$),
  '1', 'R2-L2 control: tl2, the receiving Team Lead, may decline HB (with a reason since P1-T16 round 2, QA D4)');
-- The legitimate flow, kept: the receiving Team Lead accepts HA, then records it done.
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id(), accepted_at = now()
        where id = '25e20000-0000-4000-8000-000000000001' $q$),
  '1', 'R2-L2 flow: tl2 accepts HA');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'done', notes_complete = true where id = '25e20000-0000-4000-8000-000000000001' $q$),
  '1', 'R2-L2 flow: tl2 records HA done');
select is((select status::text || ' ' || (accepted_by = 'a0000000-0000-4000-8000-000000000015')::text
           from public.handoffs where id = '25e20000-0000-4000-8000-000000000001'),
  'done true', 'R2-L2 flow: HA is done, accepted by tl2');
-- The requester's delegate (G16): the TL delegates approvals to tl2. On HC (inside social media) tl2's
-- only reach is the delegation; on HB tl2 also leads the receiving department. Either way tl2 does not
-- act for the requester on the requester's own handoff (as M-1 for requests).
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('25e40000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000015',
   work.local_date(now()) - 1, work.local_date(now()) + 5, '{approvals}');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id() where id = '25e20000-0000-4000-8000-000000000003' $q$),
  '42501', 'R2-L2 (G16a): the requester''s delegate (tl2) cannot accept HC');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
    $q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id() where id = '25e20000-0000-4000-8000-000000000003' $q$),
  '1', 'R2-L2 control (G16b): the DMH, who oversees social media, accepts HC');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id() where id = '25e20000-0000-4000-8000-000000000002' $q$),
  '42501', 'R2-L2: while the TL''s delegation runs, tl2 does not accept the TL''s HB either, although it leads performance ads');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000002',
    $q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id() where id = '25e20000-0000-4000-8000-000000000002' $q$),
  '1', 'R2-L2 control: the Business Head accepts HB');
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('25e40000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000002',
   work.local_date(now()) - 1, work.local_date(now()) + 5, '{remarks}');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000002',
    $q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id() where id = '25e20000-0000-4000-8000-000000000002' $q$),
  '1', 'R2-L2, round 2 (R2-L5 narrowed): a delegation for remarks only does not make the Business Head ineligible');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
    $q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id() where id = '25e20000-0000-4000-8000-000000000002' $q$),
  '1', 'R2-L2 control: the DMH (no delegation from the TL here) still accepts HB');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    format($q$ insert into public.handoffs (from_department_id, to_department_id, requested_by, due_on, status)
               values (%L, %L, public.current_person_id(), current_date + 5, null) $q$, pg_temp.dept('social_media'), pg_temp.dept('seo'))),
  '42501', 'R2-L2: a handoff is filed as requested, never with an empty status');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    format($q$ insert into public.handoffs (from_department_id, to_department_id, requested_by, due_on)
               values (%L, %L, public.current_person_id(), current_date + 5) $q$, pg_temp.dept('social_media'), pg_temp.dept('seo'))),
  '1', 'R2-L2 control: the TL files a handoff to SEO');

-- =====================================================================================================
-- Round 2 (orchestration/reports/P1-T04m-security.md: M-1, L-2, L-3, due_at, R2-L5)
-- =====================================================================================================
-- The two delegations from the TL above end here (as postgres), so every case below names its own.
update public.delegations set starts_on = work.local_date(now()) - 3, ends_on = work.local_date(now()) - 2
where id in ('25e40000-0000-4000-8000-000000000001', '25e40000-0000-4000-8000-000000000002');

-- Round 2 fixtures (fictional, as postgres; due two days ago unless noted):
--   T4  the TL's own task in social media, assigned and reviewed by the DMH, submitted (SEC-1);
--   T5  the Employee's task in social media, assigned by the TL, no reviewer, in progress (SEC-3);
--   T6  the DMH's own task in SEO, assigned by the BH, no reviewer, submitted (SEC-2);
--   T7  the OH's own task in Studio, assigned by the BH, no reviewer, submitted;
--   T8  tl2's own task in performance ads, assigned and reviewed by the DMH, in progress, due in 3 days;
--   T9  the Employee's task in SEO, assigned by the DMH, no reviewer, in progress;
--   T10 the Employee's task in social media, assigned and reviewed by the TL, approved yesterday;
--   T11 the Employee's task in social media, assigned and reviewed by the TL, assigned, due in 3 days;
--   T12 the Employee's task in Studio, assigned by the OH, no reviewer, in progress.
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at, status)
select v.id::uuid, v.k, v.k, d.id, d.unit_id, v.ab::uuid, v.asg::uuid, v.rv::uuid, now() + v.due::interval, v.st::public.task_status
from (values
  ('25e10000-0000-4000-8000-000000000004', 'W25-T4', 'social_media', 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000003', '-2 days', 'submitted'),
  ('25e10000-0000-4000-8000-000000000005', 'W25-T5', 'social_media', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', null, '-2 days', 'in_progress'),
  ('25e10000-0000-4000-8000-000000000006', 'W25-T6', 'seo', 'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003', null, '-2 days', 'submitted'),
  ('25e10000-0000-4000-8000-000000000007', 'W25-T7', 'studio', 'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004', null, '-2 days', 'submitted'),
  ('25e10000-0000-4000-8000-000000000008', 'W25-T8', 'performance_ads', 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000015', 'a0000000-0000-4000-8000-000000000003', '3 days', 'in_progress'),
  ('25e10000-0000-4000-8000-000000000009', 'W25-T9', 'seo', 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000010', null, '-2 days', 'in_progress'),
  ('25e10000-0000-4000-8000-000000000010', 'W25-T10', 'social_media', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', '-2 days', 'approved'),
  ('25e10000-0000-4000-8000-000000000011', 'W25-T11', 'social_media', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', '3 days', 'assigned'),
  ('25e10000-0000-4000-8000-000000000012', 'W25-T12', 'studio', 'a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000010', null, '-2 days', 'in_progress')
) v(id, k, dept, ab, asg, rv, due, st) join public.departments d on d.code = v.dept;
update public.tasks set approved_at = now() - interval '1 day', reviewed_at = now() - interval '1 day', first_pass = true
where id = '25e10000-0000-4000-8000-000000000010';
create function pg_temp.overdue(p uuid) returns int language sql as $$
  select count(*)::int from public.tasks t where t.id = p and t.due_at < now() and t.status not in ('approved', 'closed', 'cancelled');
$$;

-- ---- M-1: the TL delegates approvals to tl2 (peer Team Lead, performance ads) --------------------------
-- Without the delegation tl2 does not reach the TL's T4 at all (control, M1-19a, REST 9).
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'covering' where id = '25e10000-0000-4000-8000-000000000004' $q$),
  '0', 'M-1 control (M1-19a, REST 9): without a delegation tl2 does not reach the TL''s own T4');
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('25e40000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000015',
   work.local_date(now()) - 1, work.local_date(now()) + 5, '{approvals}');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'covering' where id = '25e10000-0000-4000-8000-000000000004' $q$),
  '42501', 'M-1 (M1-19c, REST 11): the TL''s approvals delegate (tl2) cannot cancel the TL''s own T4');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.tasks set status = 'approved', approved_at = now(), first_pass = true where id = '25e10000-0000-4000-8000-000000000004' $q$),
  '42501', 'M-1 (M1-19d, REST 12): nor approve it, with approved_at and first_pass');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.tasks set first_pass = true where id = '25e10000-0000-4000-8000-000000000004' $q$),
  '42501', 'M-1: nor set first_pass alone');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ insert into public.reviews (record_type, record_id, reviewer_id, decision)
        values ('task', '25e10000-0000-4000-8000-000000000004', public.current_person_id(), 'approved') $q$),
  '42501', 'M-1 (M1-19e): nor record an approved review of T4');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.tasks set due_at = now() + interval '7 days' where id = '25e10000-0000-4000-8000-000000000004' $q$),
  '42501', 'M-1 (M1-19g): nor move T4''s due date');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at, status, cancelled_reason)
        select 'W25-D1', 'x', d.id, d.unit_id, public.current_person_id(), 'a0000000-0000-4000-8000-000000000009', now() - interval '1 day', 'cancelled', 'x'
        from public.departments d where d.code = 'social_media' $q$),
  '42501', 'M-1: nor file a task for the TL already cancelled (the new assignee''s delegate, on insert)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.tasks set assignee_id = 'a0000000-0000-4000-8000-000000000009', status = 'cancelled', cancelled_reason = 'x'
        where id = '25e10000-0000-4000-8000-000000000005' $q$),
  '42501', 'M-1: nor hand the Employee''s T5 to the TL and cancel it in the same write (the new assignee''s delegate)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'TL away, brief withdrawn' where id = '25e10000-0000-4000-8000-000000000005' $q$),
  '1', 'M-1 control (M1-19f): tl2 still covers the TL for the Employee''s T5 and cancels it');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
    $q$ update public.tasks set status = 'approved', approved_at = now(), first_pass = true where id = '25e10000-0000-4000-8000-000000000004' $q$),
  '1', 'M-1 control: the DMH, T4''s stored reviewer, still approves it');
-- A delegation for remarks only passes no decision rights: tl2 is back to no reach on T4 (M1-19i), and the
-- DMH, T4's reviewer, decides as before while it holds one.
update public.delegations set covers = '{remarks}' where id = '25e40000-0000-4000-8000-000000000011';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'covering' where id = '25e10000-0000-4000-8000-000000000004' $q$),
  '0', 'M-1 control (M1-19i): with a remarks-only delegation tl2 reaches nothing of the TL''s');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.tasks set status = 'submitted' where id = '25e10000-0000-4000-8000-000000000008' $q$),
  '1', 'M-1 control: tl2, a remarks-only delegate, works its own T8 as usual (in progress -> submitted)');
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('25e40000-0000-4000-8000-000000000012', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000003',
   work.local_date(now()) - 1, work.local_date(now()) + 5, '{remarks,alerts}');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
    $q$ update public.tasks set status = 'approved', approved_at = now(), first_pass = true where id = '25e10000-0000-4000-8000-000000000004' $q$),
  '1', 'M-1 control: the DMH, holding the TL''s remarks and alerts delegation, still approves T4 (no decision rights passed)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
    $q$ insert into public.reviews (record_type, record_id, reviewer_id, decision)
        values ('task', '25e10000-0000-4000-8000-000000000004', public.current_person_id(), 'approved') $q$),
  '42501', 'M-1 control: its review of T4 is written by the approval itself, never by hand (P1-T14, 06_triggers_work)');
-- The narrower rule (no exemption): while the TL's approvals delegation to the DMH runs, the DMH is on the
-- TL's side of T4 too; the Business Head still decides it.
update public.delegations set covers = '{approvals}' where id = '25e40000-0000-4000-8000-000000000012';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
    $q$ update public.tasks set status = 'approved', approved_at = now(), first_pass = true where id = '25e10000-0000-4000-8000-000000000004' $q$),
  '42501', 'M-1: holding the TL''s approvals delegation, the DMH does not approve the TL''s T4 (narrower rule, no exemption)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
    $q$ insert into public.reviews (record_type, record_id, reviewer_id, decision)
        values ('task', '25e10000-0000-4000-8000-000000000004', public.current_person_id(), 'approved') $q$),
  '42501', 'M-1: nor records a review of it');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000002',
    $q$ update public.tasks set status = 'approved', approved_at = now(), first_pass = true where id = '25e10000-0000-4000-8000-000000000004' $q$),
  '1', 'M-1 control: the Business Head, no delegate, approves T4');
update public.delegations set starts_on = work.local_date(now()) - 3, ends_on = work.local_date(now()) - 2
where id in ('25e40000-0000-4000-8000-000000000011', '25e40000-0000-4000-8000-000000000012');

-- ---- M-1 through a unit head: the DMH delegates approvals to the TL (the Agency unit) ------------------
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'x' where id = '25e10000-0000-4000-8000-000000000009' $q$),
  '0', 'M-1 control: without a delegation the TL does not reach SEO (the Employee''s T9)');
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('25e40000-0000-4000-8000-000000000013', 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000009',
   work.local_date(now()) - 1, work.local_date(now()) + 5, '{approvals}');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'x' where id = '25e10000-0000-4000-8000-000000000006' $q$),
  '42501', 'M-1 (DMH unit): the DMH''s approvals delegate (the TL) cannot cancel the DMH''s own T6');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'approved', approved_at = now(), first_pass = true where id = '25e10000-0000-4000-8000-000000000006' $q$),
  '42501', 'M-1 (DMH unit): nor approve it');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set due_at = now() + interval '7 days' where id = '25e10000-0000-4000-8000-000000000006' $q$),
  '42501', 'M-1 (DMH unit): nor move its due date');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'DMH away, scope cut' where id = '25e10000-0000-4000-8000-000000000009' $q$),
  '1', 'M-1 control (DMH unit): the TL covers the DMH for the Employee''s SEO task T9 and cancels it');
update public.delegations set starts_on = work.local_date(now()) - 3, ends_on = work.local_date(now()) - 2
where id = '25e40000-0000-4000-8000-000000000013';

-- ---- M-1 through the OH as unit head: Studio headed by the OH (fixture), OH delegates approvals to tl2 --
update public.business_units set head_person_id = 'a0000000-0000-4000-8000-000000000004' where code = 'studio';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'x' where id = '25e10000-0000-4000-8000-000000000007' $q$),
  '0', 'M-1 control: without a delegation tl2 does not reach Studio (the OH''s T7)');
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('25e40000-0000-4000-8000-000000000014', 'a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000015',
   work.local_date(now()) - 1, work.local_date(now()) + 5, '{approvals}');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'x' where id = '25e10000-0000-4000-8000-000000000007' $q$),
  '42501', 'M-1 (OH unit): the OH''s approvals delegate (tl2) cannot cancel the OH''s own T7');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.tasks set status = 'approved', approved_at = now(), first_pass = true where id = '25e10000-0000-4000-8000-000000000007' $q$),
  '42501', 'M-1 (OH unit): nor approve it');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'OH away, studio slot lost' where id = '25e10000-0000-4000-8000-000000000012' $q$),
  '1', 'M-1 control (OH unit): tl2 covers the OH for the Employee''s Studio task T12 and cancels it');
update public.delegations set starts_on = work.local_date(now()) - 3, ends_on = work.local_date(now()) - 2
where id = '25e40000-0000-4000-8000-000000000014';

-- ---- due_at: the assignee side never moves it; the task's approvers do --------------------------------
-- T5's writers: the BH, the DMH (Agency unit), the TL (assigner, department lead) and the assignee.
select is(pg_temp.matrix($q$ update public.tasks set due_at = due_at + interval '7 days' where id = '25e10000-0000-4000-8000-000000000005' $q$),
  pg_temp.want('1 1 1 1 0 0 0 0 1 42501 0 0 0 0'),
  'due_at (M1-15a, REST 145): T5''s due date is moved by its approvers (BH, DMH, TL), never by its assignee (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set due_at = now() + interval '7 days' where id = '25e10000-0000-4000-8000-000000000005' $q$),
  '42501', 'due_at: the Employee''s move of T5''s due date is refused');
select is(pg_temp.overdue('25e10000-0000-4000-8000-000000000005'), 1,
  'due_at (M1-15b): T5 still counts as overdue (task_overdue, EMP-01)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set deliverable_url = 'https://drive.example/w25-t5', status = 'submitted' where id = '25e10000-0000-4000-8000-000000000005' $q$),
  '1', 'due_at control: the assignee still submits T5 with its evidence link');

-- ---- L-3: status moves per actor, on the stored row; closed_at and reviewed_at are the database's ------
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set status = 'submitted' where id = '25e10000-0000-4000-8000-000000000010' $q$),
  '42501', 'L-3 (REST 13): the assignee cannot move its approved T10 back to submitted');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set status = 'in_progress' where id = '25e10000-0000-4000-8000-000000000010' $q$),
  '42501', 'L-3: nor back to in progress');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'submitted' where id = '25e10000-0000-4000-8000-000000000010' $q$),
  '42501', 'L-3: an approved task moves only to closed, for its reviewer (the TL) as well');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'x' where id = '25e10000-0000-4000-8000-000000000010' $q$),
  '42501', 'L-3: nor is an approved task cancelled');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set status = 'draft' where id = '25e10000-0000-4000-8000-000000000009' $q$),
  '42501', 'L-3 (M1-13): the assignee does not set its task back to draft');
-- Round 3 (QA D-2): the assignee moves draft -> assigned only on a task it filed for itself.
--   T13 the Employee's draft in social media, filed by the TL (reviewer TL);
--   T14 the Employee's draft in social media, filed by the Employee itself (reviewer TL).
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at, status)
select v.id::uuid, v.k, v.k, d.id, d.unit_id, v.ab::uuid, 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009',
       now() + interval '3 days', 'draft'
from (values
  ('25e10000-0000-4000-8000-000000000013', 'W25-T13', 'a0000000-0000-4000-8000-000000000009'),
  ('25e10000-0000-4000-8000-000000000014', 'W25-T14', 'a0000000-0000-4000-8000-000000000010')
) v(id, k, ab) join public.departments d on d.code = 'social_media';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set status = 'assigned' where id = '25e10000-0000-4000-8000-000000000013' $q$),
  '42501', 'L-3 (QA D-2): the Employee does not move the TL''s draft T13 to assigned');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set status = 'assigned' where id = '25e10000-0000-4000-8000-000000000014' $q$),
  '1', 'L-3 (QA D-2) control: the Employee moves its own draft T14 to assigned');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set status = 'under_review' where id = '25e10000-0000-4000-8000-000000000002' $q$),
  '42501', 'L-3: nor start the review of its own submitted T2');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'in_progress' where id = '25e10000-0000-4000-8000-000000000001' $q$),
  '42501', 'L-3: the cancelled T1 is not put straight back to in progress, even by the TL');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'assigned' where id = '25e10000-0000-4000-8000-000000000001' $q$),
  '1', 'L-3 control: the TL re-opens the cancelled T1 as assigned work');
-- The legitimate flow on T11, kept: the assignee works it, the reviewer decides, the assignee closes it.
select is(
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set status = 'acknowledged' where id = '25e10000-0000-4000-8000-000000000011' $q$) || ' ' ||
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set status = 'in_progress' where id = '25e10000-0000-4000-8000-000000000011' $q$) || ' ' ||
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set status = 'blocked', blocked_reason = 'waiting for the brief', blocked_needed_from = 'a0000000-0000-4000-8000-000000000009' where id = '25e10000-0000-4000-8000-000000000011' $q$) || ' ' ||
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set status = 'in_progress', blocked_reason = null, blocked_needed_from = null where id = '25e10000-0000-4000-8000-000000000011' $q$) || ' ' ||
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set status = 'submitted', deliverable_url = 'https://drive.example/w25-t11' where id = '25e10000-0000-4000-8000-000000000011' $q$),
  '1 1 1 1 1', 'L-3 flow: the Employee acknowledges, starts, blocks, resumes and submits T11');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set status = 'approved' where id = '25e10000-0000-4000-8000-000000000011' $q$),
  '42501', 'L-3: the Employee does not approve its own submitted T11');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000009',
    $q$ select * from public.task_move('25e10000-0000-4000-8000-000000000011', 'changes_requested', 'Fix the brief summary') $q$),
  '1', 'L-3 flow: the reviewer (TL) requests changes on T11 (with the note P1-T14 requires, through task_move)');
select is((select (reviewed_at = now())::text from public.tasks where id = '25e10000-0000-4000-8000-000000000011'),
  'true', 'L-3: the first review decision writes reviewed_at (the database''s time, not the one sent)');
update public.tasks set reviewed_at = now() - interval '1 hour' where id = '25e10000-0000-4000-8000-000000000011';
select is(
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set status = 'in_progress' where id = '25e10000-0000-4000-8000-000000000011' $q$) || ' ' ||
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set status = 'submitted' where id = '25e10000-0000-4000-8000-000000000011' $q$) || ' ' ||
  pg_temp.keep_as('a0000000-0000-4000-8000-000000000009', $q$ update public.tasks set status = 'approved', approved_at = now(), first_pass = false where id = '25e10000-0000-4000-8000-000000000011' $q$),
  '1 1 1', 'L-3 flow: the Employee reworks and resubmits T11; the TL approves it');
select is((select (reviewed_at = now() - interval '1 hour')::text from public.tasks where id = '25e10000-0000-4000-8000-000000000011'),
  'true', 'L-3: reviewed_at stays the first decision''s time');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set status = 'closed', closed_at = '2026-01-01 00:00+00' where id = '25e10000-0000-4000-8000-000000000011' $q$),
  '1', 'L-3 flow: the Employee closes its approved T11');
select is((select (closed_at = now())::text from public.tasks where id = '25e10000-0000-4000-8000-000000000011'),
  'true', 'L-3: closing writes closed_at (the database''s time, not the one sent)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'in_progress' where id = '25e10000-0000-4000-8000-000000000011' $q$),
  '42501', 'L-3: a closed task is final, for the TL as well');
-- Nobody writes closed_at or reviewed_at by hand (T10's writers: BH, DMH, TL, the assignee).
select is(pg_temp.matrix($q$ update public.tasks set closed_at = now() - interval '5 days' where id = '25e10000-0000-4000-8000-000000000010' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 0 42501 42501 0 0 0 0'),
  'L-3 (E07): nobody writes T10''s closed_at by hand (P2-T11: the Founder reaches the row now, and the guard refuses) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.tasks set reviewed_at = now() - interval '5 days' where id = '25e10000-0000-4000-8000-000000000010' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 0 42501 42501 0 0 0 0'),
  'L-3 (E07): nor its reviewed_at (P2-T11: the Founder reaches the row now, and the guard refuses) (Q-35: the Operations Head too)');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000010',
    $q$ insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at, closed_at, reviewed_at)
        select 'W25-S9', 'W25-S9 probe', d.id, d.unit_id, public.current_person_id(), public.current_person_id(), now() + interval '1 day',
               now() - interval '9 days', now() - interval '9 days'
        from public.departments d where d.code = 'social_media' $q$),
  '1', 'L-3 control: the Employee files a task for itself');
-- P1-T14 round 2 (M-3/D1): a signed-in caller's key is replaced by the sequence's, so the row is found by title.
select is((select coalesce(closed_at::text, 'null') || ' ' || coalesce(reviewed_at::text, 'null') from public.tasks where title = 'W25-S9 probe'),
  'null null', 'L-3: closed_at and reviewed_at sent with the new task are not kept (the status is assigned)');

-- ---- L-2: the database writes accepted_at and accepted_by on the move to accepted, and freezes them -----
-- HE, HG, HH: requested by the TL, social media -> performance ads; HF the same, accepted by tl2 on 20 Dec.
insert into public.handoffs (id, from_department_id, to_department_id, brand_id, requested_by, due_on, status, accepted_by, accepted_at)
select v.id::uuid, f.id, t.id, 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', current_date + 3,
       v.st::public.handoff_status, v.ab::uuid, v.aat::timestamptz
from (values
  ('25e20000-0000-4000-8000-000000000005', 'requested', null, null),
  ('25e20000-0000-4000-8000-000000000006', 'accepted', 'a0000000-0000-4000-8000-000000000015', '2026-12-20 10:00+05:30'),
  ('25e20000-0000-4000-8000-000000000007', 'requested', null, null),
  ('25e20000-0000-4000-8000-000000000008', 'requested', null, null)
) v(id, st, ab, aat)
join public.departments f on f.code = 'social_media' join public.departments t on t.code = 'performance_ads';
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000004',
    format($q$ update public.handoffs set to_department_id = %L where id = '25e20000-0000-4000-8000-000000000005' $q$, pg_temp.dept('studio'))),
  '1', 'L-1 accepted (REST 125, Q-35): the OH re-points the requested HE to Studio');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000004',
    $q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id(), accepted_at = now() - interval '5 days'
        where id = '25e20000-0000-4000-8000-000000000005' $q$),
  '1', 'L-1 accepted (REST 126): the OH accepts HE for Studio');
select is((select (accepted_at = now())::text || ' ' || (accepted_by = 'a0000000-0000-4000-8000-000000000004')::text
           from public.handoffs where id = '25e20000-0000-4000-8000-000000000005'),
  'true true', 'L-2 (Q-12f, REST 126): accepted_at is the database''s time, not the 5 days back sent; accepted_by the OH');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000004',
    $q$ update public.handoffs set accepted_at = now() - interval '30 days' where id = '25e20000-0000-4000-8000-000000000005' $q$),
  '42501', 'L-2 (REST 129): the OH cannot backdate HE''s accepted_at afterwards');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000004',
    $q$ update public.handoffs set status = 'done', notes_complete = true where id = '25e20000-0000-4000-8000-000000000005' $q$),
  '1', 'L-1 accepted (REST 131): the OH records HE done');
select is((select status::text || ' ' || (accepted_at = now())::text from public.handoffs where id = '25e20000-0000-4000-8000-000000000005'),
  'done true', 'L-2: HE is done and keeps the acceptance time the database wrote');
-- HF's writers (handoffs_update USING): BH, OH, the requester (TL), the DMH; tl2 below.
select is(pg_temp.matrix($q$ update public.handoffs set accepted_at = now() - interval '10 days' where id = '25e20000-0000-4000-8000-000000000006' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 0 42501 0 0 0 0 0'),
  'L-2 (Q-14g): nobody backdates the accepted HF''s accepted_at, the receiving side included (P2-T11: the Founder reaches the row now, and the guard refuses)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set accepted_at = now() - interval '10 days' where id = '25e20000-0000-4000-8000-000000000006' $q$),
  '42501', 'L-2 (Q-14g): nor tl2, who accepted it');
select is(pg_temp.matrix($q$ update public.handoffs set accepted_by = public.current_person_id() where id = '25e20000-0000-4000-8000-000000000006' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 0 42501 0 0 0 0 0'),
  'L-2 (Q-14h): nobody claims HF''s acceptance afterwards (P2-T11: the Founder reaches the row now, and the guard refuses)');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'accepted' where id = '25e20000-0000-4000-8000-000000000007' $q$),
  '1', 'L-2 flow (Q-15a): tl2 accepts HG without naming itself');
select is((select (accepted_by = 'a0000000-0000-4000-8000-000000000015')::text || ' ' || (accepted_at = now())::text
           from public.handoffs where id = '25e20000-0000-4000-8000-000000000007'),
  'true true', 'L-2: the database records tl2 as accepted_by, at the database''s time');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
    $q$ update public.handoffs set accepted_by = public.current_person_id(), accepted_at = now() - interval '3 days'
        where id = '25e20000-0000-4000-8000-000000000007' $q$),
  '42501', 'L-2 (Q-15b): the DMH cannot claim HG''s acceptance afterwards');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'accepted', accepted_by = 'a0000000-0000-4000-8000-000000000003' where id = '25e20000-0000-4000-8000-000000000008' $q$),
  '42501', 'L-2: tl2 does not accept HH in the DMH''s name');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'done', notes_complete = true where id = '25e20000-0000-4000-8000-000000000007' $q$),
  '1', 'L-2 flow: the receiving unit (tl2) completes HG');

-- ---- R2-L5 narrowed: only an approvals delegation from the requester blocks a receiver -----------------
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('25e40000-0000-4000-8000-000000000015', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000015',
   work.local_date(now()) - 1, work.local_date(now()) + 5, '{remarks}');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id() where id = '25e20000-0000-4000-8000-000000000008' $q$),
  '1', 'R2-L5 narrowed (REST 89, REST 134): tl2, holding the TL''s remarks-only delegation, accepts the TL''s HH');
update public.delegations set covers = '{alerts}' where id = '25e40000-0000-4000-8000-000000000015';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id() where id = '25e20000-0000-4000-8000-000000000008' $q$),
  '1', 'R2-L5 narrowed: nor does an alerts-only delegation stop tl2');
update public.delegations set covers = '{approvals}' where id = '25e40000-0000-4000-8000-000000000015';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id() where id = '25e20000-0000-4000-8000-000000000008' $q$),
  '42501', 'R2-L5 narrowed: an approvals delegation from the requester still keeps tl2 from accepting HH');
update public.delegations set starts_on = work.local_date(now()) - 3, ends_on = work.local_date(now()) - 2
where id = '25e40000-0000-4000-8000-000000000015';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id() where id = '25e20000-0000-4000-8000-000000000008' $q$),
  '1', 'R2-L5 control: once it ends, tl2 accepts HH');

-- =====================================================================================================
-- Shape: the new building blocks and the replaced helpers keep the P1-T04 style
-- =====================================================================================================
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'private'::regnamespace
     and p.proname in ('is_above', 'can_be_task_reviewer', 'can_be_performance_reviewer')
     and p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=public, pg_temp']
     and not has_function_privilege('public', p.oid, 'EXECUTE')
     and not has_function_privilege('anon', p.oid, 'EXECUTE')
     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  3, 'the 3 new private building blocks: definer, stable, search_path = public, pg_temp; nobody may execute them');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ select private.can_be_task_reviewer('a0000000-0000-4000-8000-000000000006', public.current_person_id(), null, null) $q$),
  '42501', 'authenticated cannot call them directly (they run inside can_write_task and can_write_performance_review)');
select is(
  array(select p.oid::regprocedure::text from pg_proc p
        where p.pronamespace = 'public'::regnamespace
          and p.proname in ('can_write_task', 'can_write_handoff', 'can_write_performance_review')
          and p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=public, pg_temp']
          and not has_function_privilege('anon', p.oid, 'EXECUTE')
          and has_function_privilege('authenticated', p.oid, 'EXECUTE')
        order by 1),
  array['can_write_handoff(uuid,uuid,uuid,uuid,uuid,uuid,handoff_status,uuid,timestamp with time zone)',
        'can_write_performance_review(uuid,uuid,uuid,perf_review_status)',
        'can_write_task(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,task_status,boolean,timestamp with time zone)'],
  'the three replaced write helpers keep their one signature, definer, stable, search_path, grants');
select is(
  (select p.prosecdef::text || ' ' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
   from pg_proc p where p.oid = 'private.guard_performance_reviews()'::regprocedure),
  'false false', 'guard_performance_reviews stays invoker, and nobody signed in may execute it');
-- Round 2: the two guards are invoker, search_path set, and nobody signed in may execute them; their
-- triggers are BEFORE ROW (tgtype: row 1 + before 2 + insert 4 + update 16).
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'private'::regnamespace and p.proname in ('guard_tasks', 'guard_handoffs')
     and not p.prosecdef and p.proconfig = array['search_path=public, pg_temp']
     and not has_function_privilege('public', p.oid, 'EXECUTE')
     and not has_function_privilege('anon', p.oid, 'EXECUTE')
     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  2, 'round 2: guard_tasks and guard_handoffs are invoker, search_path = public, pg_temp, and nobody may execute them');
select is(
  array(select c.relname::text || '.' || tg.tgname::text || ' -> ' || pr.proname::text || ' ' || tg.tgtype
        from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join pg_proc pr on pr.oid = tg.tgfoid
        where tg.tgname in ('guard_tasks', 'guard_handoffs') order by 1),
  array['handoffs.guard_handoffs -> guard_handoffs 19', 'tasks.guard_tasks -> guard_tasks 23'],
  'round 2: tasks has a BEFORE INSERT OR UPDATE row guard, handoffs a BEFORE UPDATE row guard');
select ok(
  (select p.with_check ~ 'draft' and p.with_check ~ 'completed_at IS NULL' and p.with_check ~ 'can_write_performance_review'
   from pg_policies p where p.schemaname = 'public' and p.tablename = 'performance_reviews' and p.policyname = 'performance_reviews_insert'),
  'performance_reviews_insert: a draft, not completed, through can_write_performance_review');

-- Round 2: a signed-in caller with no person record (here through a test-only policy, as P1-T05's audit
-- probe does) is held to the assignee side's rules on tasks: a plain edit passes, cancelling and moving
-- the due date do not.
create policy qa_25_unlinked on public.tasks for all to authenticated using (true) with check (true);
select is(pg_temp.run_as('a0000000-0000-4000-8000-0000000000ff',
    $q$ update public.tasks set title = title || ' (edit)' where id = '25e10000-0000-4000-8000-000000000004' $q$),
  '1', 'round 2 control: a signed-in caller with no person record still makes a plain edit (P1-T05''s audit probe)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-0000000000ff',
    $q$ update public.tasks set status = 'cancelled', cancelled_reason = 'x' where id = '25e10000-0000-4000-8000-000000000004' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-0000000000ff',
    $q$ update public.tasks set due_at = now() + interval '9 days' where id = '25e10000-0000-4000-8000-000000000004' $q$),
  '42501 42501', 'round 2: nor does it cancel a task or move its due date, even where a policy lets it write');
drop policy qa_25_unlinked on public.tasks;

select * from finish();
rollback;

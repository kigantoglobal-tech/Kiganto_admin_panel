-- P1-T04 round 3 (tests only): the six round 2 rules that QA round 2 found untested (orchestration/
-- reports/P1-T04-qa.md, "# Round 2", D-8). The code is unchanged since round 2; each section below fails
-- under QA's matching mutant (in brackets) and passes on the real code.
--   H-1 (c)  HR never names as manager someone below HR in the line, even one who holds a managing post
--            (N01: guard_people without in_line_of(new.manager_id)).
--   M-1      the delegate rule binds a Team Lead as well: a Team Lead whom the Employee has delegated to
--            does not decide the Employee's requests, although the Team Lead is the Employee's manager
--            (N17: can_decide_request_of exempts team_lead).
--   M-2      the assignee never closes their own task unless it was approved (N20: can_write_task without
--            the closed-unless-approved clause); accepted_by, when it changes, is the person accepting
--            (N22: can_write_handoff without accepted_by = me).
--   M-3      after submission only the stored reviewer changes a performance review: HR cannot make
--            itself the reviewer and change the score in the same update (N23: guard_performance_reviews
--            checks new.reviewer_id).
--   D-2      Finance uploads the billing sheets (invoices, payments) and, since P1-T18 round 2 (the
--            coordinator's decision: the spec's imp @finance sheet, which only Finance may write),
--            people_costs; no other template. HR loads people, people_private and (user decision
--            2026-12-23) people_costs. Uploads go through public.import_start only.
-- Fixtures are fictional and inserted as postgres in this rolled-back transaction. Users: the 14 seeded
-- people (harness below), plus tl4 and tl5 (H-1 only).
begin;
select plan(38);

-- ---- sign-in (same harness as 24_security_r2) ----------------------------------------------------------
-- Each seeded person is linked to a fictional auth user id equal to their person id, inside this
-- transaction. pg_temp.run_as(person, sql) signs in as that person, runs the statement, always rolls it
-- back, and answers with the number of rows it read or changed, or its SQLSTATE (42501 = refused).
-- pg_temp.matrix(sql) does this for the 14 seeded users in the order founder, bh, dmh, oh, hos, exec,
-- ops, am, tl, emp, hr, talent, fin, admin. pg_temp.keep_as is run_as without the rollback.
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

-- An expected matrix from 14 answers in user order: pg_temp.want('1 1 0 ...').
create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;

select is(
  array(select p.role::text from pg_temp.users u join public.people p on p.id = u.id order by u.n),
  '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance,portal_admin}'::text[],
  'the 14 seeded users hold the 14 roles in the order used below');
select is(
  array(select count(*)::int from public.people p join pg_temp.users u on u.id = p.id
        where p.employment_status = 'exited' or p.exit_on is not null),
  '{0}'::int[], 'nobody seeded has exited or has an exit_on (P1-T06 round 2 access rule)');

-- Seed line used below (manager_id): 02 BH -> 01 Founder; 03 DMH, 05 HoS, 11 HR -> 02; 09 TL -> 03;
-- 10 Employee -> 09; 12 Talent -> 11. Task 1 (KG-1001): in progress, assignee the Employee, assigned and
-- reviewed by the TL, social media, demo-foods. Task 2: submitted, the same people. Task 9: in progress,
-- assignee the TL, assigned and reviewed by the DMH, social media (which the TL leads). Task 18:
-- approved, assignee the AM, test-threads (the AM's brand).

-- =====================================================================================================
-- H-1 (c) [N01]: below the Founder and the Business Head, the new manager holds a managing post AND is
-- not the caller or below the caller (guard_people: public.in_line_of(new.manager_id) refuses). The seed
-- has no managing post below HR, so rule (b) refused every case 24_security_r2 tests before rule (c) was
-- reached. tl4 is a Team Lead of talent management who reports to HR; tl5 is a Team Lead of HR who
-- reports to tl4, two levels below HR.
-- =====================================================================================================
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, auth_user_id)
select x.id::uuid, x.email, x.name, 'team_lead', d.unit_id, d.id, x.manager::uuid, 'active', x.id::uuid
from (values ('a0000000-0000-4000-8000-000000000031', 'r3.talent.lead@kigantoglobal.test', 'R3 Talent Lead', 'talent',
              'a0000000-0000-4000-8000-000000000011'),
             ('a0000000-0000-4000-8000-000000000032', 'r3.hr.lead@kigantoglobal.test', 'R3 HR Lead', 'hr',
              'a0000000-0000-4000-8000-000000000031')) as x(id, email, name, dept, manager)
join public.departments d on d.code = x.dept;

select is(pg_temp.val_as('a0000000-0000-4000-8000-000000000011',
    $q$ select concat_ws(' ', public.in_line_of('a0000000-0000-4000-8000-000000000031')::text,
                              public.in_line_of('a0000000-0000-4000-8000-000000000032')::text) $q$),
  'true true', 'H-1 (c) fixture: tl4 and tl5 (Team Leads, managing posts) are below HR in the line');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.people set manager_id = 'a0000000-0000-4000-8000-000000000031' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  '42501', 'H-1 (c): HR cannot put the Employee under tl4, a managing post that reports to HR');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.people set manager_id = 'a0000000-0000-4000-8000-000000000032' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  '42501', 'H-1 (c): nor under tl5, two levels below HR (the whole line, not only direct reports)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.people set manager_id = 'a0000000-0000-4000-8000-000000000031' where id = 'a0000000-0000-4000-8000-000000000012' $q$),
  '42501', 'H-1 (c): nor move Talent (a base role) under tl4');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.people (work_email, full_name, role, unit_id, manager_id)
        select 'r3.report@kigantoglobal.test', 'R3 Report', 'employee', id, 'a0000000-0000-4000-8000-000000000031'
        from public.business_units where code = 'shared' $q$),
  '42501', 'H-1 (c): nor create a person who reports to tl4');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.people set manager_id = 'a0000000-0000-4000-8000-000000000005' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  '1', 'H-1 control: HR may put the Employee under the Head of Sales (a managing post outside HR''s line)');
-- tl4 (and tl5 with it) moved out of HR's line, as postgres: the same Team Leads are now allowed. So the
-- refusals above come from the line, not from the people.
update public.people set manager_id = 'a0000000-0000-4000-8000-000000000002' where id = 'a0000000-0000-4000-8000-000000000031';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.people set manager_id = 'a0000000-0000-4000-8000-000000000031' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  '1', 'H-1 control: once tl4 reports to the Business Head, HR may put the Employee under tl4');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.people set manager_id = 'a0000000-0000-4000-8000-000000000032' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  '1', 'H-1 control: and under tl5');
update public.people set manager_id = 'a0000000-0000-4000-8000-000000000011' where id = 'a0000000-0000-4000-8000-000000000031';

-- =====================================================================================================
-- M-1 [N17]: a delegate never decides a request of whoever has a running delegation to them, whatever it
-- covers and whatever other power the delegate holds; only the Founder and the Business Head are exempt
-- (can_decide_request_of). Here the delegate is a Team Lead who is also the requester's manager: the
-- Employee delegates to the TL. LE: the Employee's leave; AE: the Employee's access request.
-- =====================================================================================================
insert into public.leave_requests (id, person_id, from_date, to_date, kind, reason) values
  ('26100000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000010', '2027-01-25', '2027-01-26', 'casual', 'LEAVE-R3');
insert into public.access_requests (id, person_id, scope_type, scope_id, reason) values
  ('26200000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000010', 'brand', 'b0000000-0000-4000-8000-000000000005', 'need it (R3)');
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('26300000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009',
   work.local_date(now()) - 1, work.local_date(now()) + 5, '{approvals}');

select is(pg_temp.val_as('a0000000-0000-4000-8000-000000000009',
    $q$ select public.delegated_to_me('a0000000-0000-4000-8000-000000000010')::text $q$),
  'true', 'M-1 fixture: the Employee''s delegation to the TL is running');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.leave_requests set status = 'approved' where id = '26100000-0000-4000-8000-000000000010' $q$),
  '42501', 'M-1: the TL, the Employee''s delegate, does not approve the Employee''s leave, although the TL is the manager');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.leave_requests set status = 'declined' where id = '26100000-0000-4000-8000-000000000010' $q$),
  '42501', 'M-1: nor declines it');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.access_requests set status = 'approved' where id = '26200000-0000-4000-8000-000000000010' $q$),
  '0', 'M-1: nor decides the Employee''s access request (the row is out of the TL''s update reach)');
update public.delegations set covers = '{remarks}' where id = '26300000-0000-4000-8000-000000000001';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.leave_requests set status = 'approved' where id = '26100000-0000-4000-8000-000000000010' $q$),
  '42501', 'M-1: a delegation that covers remarks only blocks the TL as well (whatever it covers)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
    $q$ update public.leave_requests set status = 'approved' where id = '26100000-0000-4000-8000-000000000010' $q$),
  '1', 'M-1 control: the DMH, above the TL and no delegate, approves the Employee''s leave');
-- The delegation ended yesterday (as postgres): the TL decides again.
update public.delegations set starts_on = work.local_date(now()) - 3, ends_on = work.local_date(now()) - 1
where id = '26300000-0000-4000-8000-000000000001';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.leave_requests set status = 'approved' where id = '26100000-0000-4000-8000-000000000010' $q$),
  '1', 'M-1 control: after the delegation ends, the TL approves the Employee''s leave');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.access_requests set status = 'approved' where id = '26200000-0000-4000-8000-000000000010' $q$),
  '1', 'M-1 control: and decides the Employee''s access request');

-- =====================================================================================================
-- M-2 tasks [N20]: whoever is the assignee, before or after the write, does not move the task to closed
-- unless it was approved (can_write_task), whatever other branch they pass. Writers who are not the
-- assignee keep their rights.
-- =====================================================================================================
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set status = 'closed' where id = 'd0000000-0000-4000-8000-000000000001' $q$),
  '42501', 'M-2: the Employee cannot close task 1, assigned to them, in progress and never approved');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set status = 'closed' where id = 'd0000000-0000-4000-8000-000000000002' $q$),
  '42501', 'M-2: nor task 2, submitted but not approved');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'closed' where id = 'd0000000-0000-4000-8000-000000000009' $q$),
  '42501', 'M-2: the TL cannot close task 9, assigned to them, although they lead its department');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'closed' where id = 'd0000000-0000-4000-8000-000000000001' $q$),
  '1', 'M-2 control: the TL, who assigned task 1 and is not its assignee, closes it');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000008',
    $q$ update public.tasks set status = 'closed' where id = 'd0000000-0000-4000-8000-000000000018' $q$),
  '1', 'M-2 control: the AM closes task 18, assigned to them, which is approved');
-- Task 1 approved (as postgres): its assignee may now close it.
update public.tasks set status = 'approved', approved_at = now(), first_pass = true
where id = 'd0000000-0000-4000-8000-000000000001';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set status = 'closed' where id = 'd0000000-0000-4000-8000-000000000001' $q$),
  '1', 'M-2 control: once task 1 is approved, the Employee closes it');
update public.tasks set status = 'in_progress', approved_at = null, first_pass = null
where id = 'd0000000-0000-4000-8000-000000000001';

-- =====================================================================================================
-- M-2 handoffs [N22]: accepting (or a change of accepted_by) is the receiving side's, and accepted_by,
-- when it changes, is the caller (can_write_handoff). HS: social media -> studio, demo-foods, requested
-- by the TL. Its receiving side: the Business Head and the Operations Head (studio is in the OH's units
-- by grant). Writers who reach it (handoffs_update USING): BH, OH, the requester (TL) and the DMH (over
-- social media). The others do not reach the row (0).
-- =====================================================================================================
insert into public.handoffs (id, from_department_id, to_department_id, brand_id, requested_by, due_on)
select '26400000-0000-4000-8000-000000000001', f.id, t.id, 'b0000000-0000-4000-8000-000000000001',
       'a0000000-0000-4000-8000-000000000009', '2027-01-12'
from public.departments f, public.departments t where f.code = 'social_media' and t.code = 'studio';

select is(pg_temp.matrix($q$ update public.handoffs set status = 'accepted', accepted_by = 'a0000000-0000-4000-8000-000000000010', accepted_at = now()
                             where id = '26400000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 0 42501 0 0 0 0 0'),
  'M-2: nobody accepts HS naming another person (the Employee) as accepted_by, the receiving side included (P2-T11: the Founder reaches the row now, and the guard refuses)');
select is(pg_temp.matrix($q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id(), accepted_at = now()
                             where id = '26400000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 42501 1 0 0 0 0 42501 0 0 0 0 0'),
  'M-2 control: the receiving side (BH, OH) accepts HS in its own name; not the DMH (not receiving), not the requester (P2-T11: the Founder too)');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000004',
    $q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id(), accepted_at = now()
        where id = '26400000-0000-4000-8000-000000000001' $q$),
  '1', 'M-2 fixture: the OH accepts HS (kept)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000004',
    $q$ update public.handoffs set accepted_by = 'a0000000-0000-4000-8000-000000000010' where id = '26400000-0000-4000-8000-000000000001' $q$),
  '42501', 'M-2: the OH cannot re-point accepted_by of the accepted HS to the Employee');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000002',
    $q$ update public.handoffs set accepted_by = 'a0000000-0000-4000-8000-000000000003' where id = '26400000-0000-4000-8000-000000000001' $q$),
  '42501', 'M-2: nor the Business Head to the DMH');

-- =====================================================================================================
-- M-3 [N23]: after submission the score, comments, status, person, reviewer and cycle are the STORED
-- reviewer's (guard_performance_reviews compares old.reviewer_id with the caller). HR, who may write
-- reviews of others, cannot name itself reviewer and change the review in the same update. PS: the
-- Employee's submitted review, reviewer the TL; PA: the Employee's acknowledged review, reviewer the TL.
-- =====================================================================================================
insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on, score, strengths, status) values
  ('26500000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'R3-S', 'a0000000-0000-4000-8000-000000000009', '2026-12-31', 2.0, 'PR-R3-S', 'submitted'),
  ('26500000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000010', 'R3-A', 'a0000000-0000-4000-8000-000000000009', '2026-06-30', 3.0, 'PR-R3-A', 'acknowledged');

select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set reviewer_id = public.current_person_id(), score = 4.0
        where id = '26500000-0000-4000-8000-000000000001' $q$),
  '42501', 'M-3: HR cannot make itself the reviewer of the submitted PS and change its score in one update');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set reviewer_id = public.current_person_id()
        where id = '26500000-0000-4000-8000-000000000001' $q$),
  '42501', 'M-3: nor make itself PS''s reviewer alone');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set reviewer_id = public.current_person_id(), strengths = 'R3-REWRITTEN'
        where id = '26500000-0000-4000-8000-000000000002' $q$),
  '42501', 'M-3: nor take over the acknowledged PA and rewrite its strengths');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set reviewer_id = 'a0000000-0000-4000-8000-000000000003', score = 4.0
        where id = '26500000-0000-4000-8000-000000000001' $q$),
  '42501', 'M-3: nor hand PS to the DMH with a new score');
select is(pg_temp.matrix($q$ update public.performance_reviews set score = 4.0 where id = '26500000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 0 42501 42501 42501 0 0 0'),
  'M-3 (P4-T05): after submission nobody changes PS''s score, its reviewer (TL) included (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');

-- =====================================================================================================
-- D-2 [N27]: uploads follow docs/04 §3 (LOG.md P1-T04 round 2 decisions): the Portal Admin any sheet,
-- Finance the billing sheets (invoices, payments), HR the people sheets (people, people_private), and
-- (P1-T24, user decision 2026-12-24) the Founder, the Business Head and the leads and heads brands and
-- brand_members; nobody else. Every import template (templates/import/*.csv, the spec's 41) as each of
-- the 14 users.
-- =====================================================================================================
create function pg_temp.sheets() returns text[] language sql immutable as $$
  select '{ad_accounts,allowed_email_domains,brand_contacts,brand_links,brand_members,brands,business_units,calls,client_issues,competitors,content_items,contract_services,contracts,creators,delegations,departments,growth_plans,holidays,invoices,kpi_targets,milestones,opportunities,payments,people,people_costs,people_private,projects,proposals,qc_templates,requisitions,sectors,seo_keywords,seo_sites,services,social_accounts,sow_items,sows,studio_categories,studio_items,task_templates,tasks}'::text[];
$$;
-- 'ok=<sheets uploaded> refused=<n> other=<n>' for one person: every template, each insert rolled back.
create function pg_temp.uploads(p uuid) returns text language sql as $$
  select 'ok={' || coalesce(string_agg(x.s, ',' order by x.s collate "C") filter (where x.r = '1'), '') || '}'
         || ' refused=' || count(*) filter (where x.r = '42501')
         || ' other=' || count(*) filter (where x.r not in ('1', '42501'))
  from (select s, replace(pg_temp.run_as(p, format($q$ select 1 from (select public.import_start(%L, %L) r) x where r ->> 'ok' = 'true' $q$,
                                                       s, s || '.csv')), '0', '42501') as r
        from unnest(pg_temp.sheets()) s) x;
$$;

select is(cardinality(pg_temp.sheets()), 41, 'D-2 fixture: 41 import templates');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000013',
    $q$ select 1 from (select public.import_start('people_costs', 'people_costs.csv') r) x where r ->> 'ok' = 'true' $q$),
  '1', 'D-2: Finance uploads people_costs (P1-T18 round 2: the spec''s imp @finance sheet, which only Finance may write)');
select is(pg_temp.uploads('a0000000-0000-4000-8000-000000000013'),
  'ok={invoices,payments,people_costs} refused=38 other=0', 'D-2: Finance uploads invoices, payments and people_costs, and every other template is refused');
select is(array(select u.who || ' ' || pg_temp.uploads(u.id) from pg_temp.users u order by u.n),
  array(select u.who || ' ' || case u.who
                 when 'hr' then 'ok={holidays,people,people_costs,people_private} refused=37 other=0'
                 when 'fin' then 'ok={invoices,payments,people_costs} refused=38 other=0'
                 when 'admin' then 'ok={' || (select string_agg(s, ',' order by s collate "C") from unnest(pg_temp.sheets()) s)
                                   || '} refused=0 other=0'
                 -- P1-T24 (user decision 2026-12-24): brand uploads at go-live
                 -- P2-T11: every sheet but people_private, which stays with HR
                 when 'founder' then 'ok={' || (select string_agg(s, ',' order by s collate "C") from unnest(pg_temp.sheets()) s where s <> 'people_private')
                                     || '} refused=1 other=0'
                 when 'bh' then 'ok={' || (select string_agg(s, ',' order by s collate "C") from unnest(pg_temp.sheets()) s where s <> 'people_private')
                                || '} refused=1 other=0'
                 when 'dmh' then 'ok={brand_members,brands} refused=39 other=0'
                 when 'oh' then 'ok={brand_members,brands} refused=39 other=0'
                 when 'hos' then 'ok={brand_members,brands,contract_services,contracts} refused=37 other=0'
                 when 'am' then 'ok={brand_members,brands} refused=39 other=0'
                 when 'tl' then 'ok={brand_members,brands} refused=39 other=0'
                 else 'ok={} refused=41 other=0' end
        from pg_temp.users u order by u.n),
  'D-2: every template as each user: the Portal Admin all, Finance billing, HR people sheets and holidays (P5), the leads and heads the two brand sheets (P1-T24), the Head of Sales also contracts and their services (P5), the Founder and the Business Head all but people_private (P2-T11), nobody else');

select * from finish();
rollback;

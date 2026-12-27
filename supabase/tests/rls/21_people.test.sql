-- P1-T04: People module RLS (requisitions, candidates, leave_requests, hr_requests,
-- employee_onboarding_items, policy_acknowledgements, role_profiles, joiner_setups, setup_requests,
-- sheet_templates, sheet_template_columns, work_sheets, work_sheet_columns, work_sheet_rows,
-- person_setup_steps; docs/04 §3 "Hiring", "Leave", "Onboarding"; docs/04 §6 and §7), for the 14
-- seeded users. role_profiles, sheet_templates and sheet_template_columns are seeded (14, 19 and 192
-- rows); every other row is a fictional fixture in a rolled-back transaction, with @kigantoglobal.test
-- addresses. Expected counts are worked out in the comments.
-- Hidden columns checked here (no table-level SELECT; *_public views with row-and-column accessors):
--   candidates.email, leave_requests.reason, hr_requests.summary, joiner_setups.draft,
--   work_sheets.google_file_id and url.
-- Self-approval is closed as a row rule (LOG P1-T04 decision 10): leave, HR and setup requests are filed
-- only in their initial status, nobody moves a request of their own to a decided status, and the
-- requester (person_id) of a leave or HR request is not updatable.
-- Every module test ends with the access rule of P1-T06 round 2: a person whose exit_on (last working day)
-- has passed in IST gets nothing, whatever their status; exit_on today changes nothing; then an exited
-- person gets nothing either.
begin;
select plan(83);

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
-- Seeded rows (seed/reference.sql)
-- =====================================================================================================
select is((select count(*)::int from public.role_profiles), 14, 'seed: 14 role profiles');
select is((select count(*)::int from public.sheet_templates), 19, 'seed: 19 sheet templates');
select is((select count(*)::int from public.sheet_template_columns), 192, 'seed: 192 sheet template columns');
select is(pg_temp.matrix('select 1 from public.role_profiles'), pg_temp.everyone('14'), 'role_profiles: everyone reads all 14');
select is(pg_temp.matrix('select 1 from public.sheet_templates'), pg_temp.everyone('19'), 'sheet_templates: everyone reads all 19');
select is(pg_temp.matrix('select 1 from public.sheet_template_columns'), pg_temp.everyone('192'), 'sheet_template_columns: everyone reads all 192');

-- =====================================================================================================
-- Fixtures (fictional), inserted as postgres
-- =====================================================================================================
insert into public.requisitions (id, department_id, role_title, requested_by) values
  ('21000000-0000-4000-8000-000000000001', pg_temp.dept('social_media'), 'Content writer', 'a0000000-0000-4000-8000-000000000009'),
  ('21000000-0000-4000-8000-000000000002', pg_temp.dept('sales'), 'Sales executive', 'a0000000-0000-4000-8000-000000000012');
insert into public.candidates (id, requisition_id, name, email) values
  ('21100000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', 'Candidate One', 'cand.one@kigantoglobal.test'),
  ('21100000-0000-4000-8000-000000000002', '21000000-0000-4000-8000-000000000002', 'Candidate Two', 'cand.two@kigantoglobal.test');
insert into public.leave_requests (id, person_id, from_date, to_date, kind, reason) values
  ('21200000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', '2027-01-04', '2027-01-05', 'casual', 'Family function'),
  ('21200000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000005', '2027-01-06', '2027-01-06', 'sick', 'Fever');
insert into public.hr_requests (id, person_id, summary) values
  ('21300000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'Payslip correction'),
  ('21300000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000006', 'Address change');
-- OB1: the Employee's laptop (category it, no owner). OB2: Talent's handbook item, owned by Finance.
insert into public.employee_onboarding_items (id, person_id, item, category, owner_id) values
  ('21400000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'Laptop', 'it', null),
  ('21400000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000012', 'Read the handbook', 'hr', 'a0000000-0000-4000-8000-000000000013');
insert into public.policy_acknowledgements (id, person_id, policy, assigned_on) values
  ('21500000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'Leave policy', '2026-12-01'),
  ('21500000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000014', 'Leave policy', '2026-12-01');
-- JS1 draft (manager TL); JS2 created (manager TL); JS3 created (manager the Employee, who has no reports).
insert into public.joiner_setups (id, work_email, full_name, status, manager_id, draft) values
  ('21600000-0000-4000-8000-000000000001', 'new.joiner1@kigantoglobal.test', 'New Joiner One', 'draft',
   'a0000000-0000-4000-8000-000000000009', '{"private_note": "x"}'),
  ('21600000-0000-4000-8000-000000000002', 'new.joiner2@kigantoglobal.test', 'New Joiner Two', 'created',
   'a0000000-0000-4000-8000-000000000009', '{"private_note": "y"}'),
  ('21600000-0000-4000-8000-000000000003', 'new.joiner3@kigantoglobal.test', 'New Joiner Three', 'created',
   'a0000000-0000-4000-8000-000000000010', '{"private_note": "z"}');
-- SR1: the Employee joins b1, approver the AM. SR2: the Sales executive, approver the Head of Sales.
insert into public.setup_requests (id, person_id, kind, scope_id, approver_id) values
  ('21700000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'brand_member',
   'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000008'),
  ('21700000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000006', 'scope_grant',
   pg_temp.dept('sales'), 'a0000000-0000-4000-8000-000000000005');
-- WS1: the Employee's sheet; WS2: the Portal Admin's sheet. One column on WS1, one row on each.
insert into public.work_sheets (id, person_id, setup_by, google_file_id, url) values
  ('21800000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'hr', 't04-file-1', 'https://sheets.example.test/t04-1'),
  ('21800000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000014', 'hr', 't04-file-2', 'https://sheets.example.test/t04-2');
insert into public.work_sheet_columns (id, work_sheet_id, col_key, label, col_type, col_order) values
  ('21810000-0000-4000-8000-000000000001', '21800000-0000-4000-8000-000000000001', 'hours', 'Hours', 'number', 1);
insert into public.work_sheet_rows (id, work_sheet_id, person_id, row_key, cells, read_at) values
  ('21820000-0000-4000-8000-000000000001', '21800000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', '2026-12-21', '{"hours": 8}', now()),
  ('21820000-0000-4000-8000-000000000002', '21800000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000014', '2026-12-21', '{"hours": 7}', now());
insert into public.person_setup_steps (id, person_id, step_code, label, link_path) values
  ('21900000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 't04_profile', 'Fill your profile', '/me'),
  ('21900000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000005', 't04_profile', 'Fill your profile', '/me');

-- can_see_person(p) = Founder, BH, HR, or in_line_of(p) (p and everyone above p). The lines used below:
--   emp: emp, tl, dmh, bh, founder.   hos: hos, bh, founder.   exec: exec, hos, bh, founder.
--   talent: talent, hr, bh, founder.   admin: admin, bh, founder.

-- =====================================================================================================
-- Hiring
-- =====================================================================================================
-- RQ1 (social media): top, hr, talent; tl (leads social media). RQ2 (sales): top, hr, talent. The Head of
-- Sales is named lead of sales in the seed, but led reach counts for Team Leads only (round 2).
select is(pg_temp.matrix('select 1 from public.requisitions'),
  pg_temp.want('2 2 0 0 0 0 0 0 1 0 2 2 0 0'), 'requisitions: Talent, HR, top, the department''s Team Lead');
select is(pg_temp.matrix(format($q$ insert into public.requisitions (department_id, role_title, requested_by)
    values (%L, 'Designer', public.current_person_id()) returning id $q$, pg_temp.dept('social_media'))),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 1 42501 42501'),
  'requisitions insert (social media, own name): BH, Talent, its TL (P2-T11: the Founder too)');
select is(pg_temp.matrix(format($q$ insert into public.requisitions (department_id, role_title, requested_by)
    values (%L, 'Designer', public.current_person_id()) returning id $q$, pg_temp.dept('sales'))),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501'),
  'requisitions insert (sales): BH, Talent (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ insert into public.requisitions (department_id, role_title, requested_by)
    select department_id, 'Forged', 'a0000000-0000-4000-8000-000000000002' from public.requisitions
    where id = '21000000-0000-4000-8000-000000000001' returning id $q$),
  pg_temp.want('42501 1 0 0 0 0 0 0 42501 0 42501 42501 0 0'),
  'requisitions insert in the BH''s name: only the BH (0 = could not read the source row)');
select is(pg_temp.matrix($q$ update public.requisitions set reason = 'Growth' where id = '21000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 1 0 0 1 0 0'), 'requisitions update (RQ1): BH, Talent, TL (P2-T11: the Founder too)');
select is(pg_temp.matrix(format($q$ update public.requisitions set department_id = %L where id = '21000000-0000-4000-8000-000000000001' $q$,
    pg_temp.dept('sales'))),
  pg_temp.want('1 1 0 0 0 0 0 0 42501 0 0 1 0 0'), 'R2: the TL cannot move RQ1 to sales (P2-T11: the Founder too)');

select is(pg_temp.matrix('select 1 from public.candidates'),
  pg_temp.want('2 2 0 0 0 0 0 0 1 0 2 2 0 0'), 'candidates: as the requisition');
select is(pg_temp.matrix('select email from public.candidates'), pg_temp.everyone('42501'),
  'candidates: email is not selectable on the table (pii)');
select is(pg_temp.matrix('select 1 from public.candidates_public where email is not null'),
  pg_temp.want('2 2 0 0 0 0 0 0 0 0 2 2 0 0'), 'candidates_public: email for Founder, BH, HR, Talent; not the hiring TL');
-- P4-T07: candidates are added to an approved or open requisition; triggers/hiring has the rest.
update public.requisitions set status = 'open' where id = '21000000-0000-4000-8000-000000000001';
select is(pg_temp.matrix($q$ insert into public.candidates (requisition_id, name) values ('21000000-0000-4000-8000-000000000001', 'Candidate Three') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 1 42501 42501'), 'candidates insert (RQ1): BH, Talent, TL (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.candidates set source = 'Referral' where id = '21100000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 42501 1 0 0'), 'candidates update (RQ2): BH, Talent; HR records the offer and joining through move_candidate (P4-T07) (P2-T11: the Founder too)');

-- =====================================================================================================
-- Leave and HR requests
-- =====================================================================================================
-- LR1 (emp): top, hr, emp, tl, dmh. LR2 (hos): top, hr, hos.
select is(pg_temp.matrix('select 1 from public.leave_requests'),
  pg_temp.want('2 2 1 0 1 0 0 0 1 1 2 0 0 0'), 'leave_requests: the person, their line, HR, top');
select is(pg_temp.matrix('select reason from public.leave_requests'), pg_temp.everyone('42501'),
  'leave_requests: reason is not selectable on the table (pii)');
select is(pg_temp.matrix('select 1 from public.leave_requests_public where reason is not null'),
  pg_temp.want('2 2 1 0 1 0 0 0 1 1 2 0 0 0'), 'leave_requests_public: reason for the same audience as the row');
select is(pg_temp.matrix($q$ insert into public.leave_requests (person_id, from_date, to_date, kind)
    values (public.current_person_id(), '2027-02-01', '2027-02-01', 'casual') returning id $q$),
  pg_temp.everyone('1'), 'leave_requests insert: everyone for themself');
select is(pg_temp.matrix($q$ insert into public.leave_requests (person_id, from_date, to_date, kind)
    values ('a0000000-0000-4000-8000-000000000010', '2027-02-01', '2027-02-01', 'casual') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 1 1 42501 42501 42501'),
  'leave_requests insert for the Employee: the Employee and HR (P2-T11: the Founder and the Business Head too)');
-- No self-approval (LOG P1-T04 decision 10). A leave is filed only as pending: the Employee filing their
-- own, and HR filing it for them, are both refused when the row says approved.
select is(pg_temp.matrix($q$ insert into public.leave_requests (person_id, from_date, to_date, kind, status)
    values ('a0000000-0000-4000-8000-000000000010', '2027-02-02', '2027-02-02', 'casual', 'approved') returning id $q$),
  pg_temp.everyone('42501'), 'self-approval: a leave is filed only as pending (the Employee and HR refused for approved)');
-- LR1 (emp) to approved: the line decides (bh, dmh, tl: can_manage_person) and HR; the Employee reaches
-- the row but may not approve their own leave. The Founder reaches the row (top of the line) but decides
-- only as direct manager or Q-19 cover (round 2, QA D-4); the Employee's manager is the TL, whose manager
-- is the DMH, so the Founder is refused (42501, the new row fails can_decide_request_of).
select is(pg_temp.matrix($q$ update public.leave_requests set status = 'approved' where id = '21200000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 42501 1 0 0 0'), 'leave_requests update (LR1) to approved: their line below the Founder and HR; not the Employee (own), not the Founder (D-4) (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.leave_requests set status = 'cancelled' where id = '21200000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 1 0 0 0'), 'leave_requests update (LR1) to cancelled: the Employee withdraws their own; line, HR; not the Founder (D-4) (P2-T11: the Founder too)');
-- LR3: HR's own leave (inserted here, after the reads above). HR updates every leave, but not their own to
-- approved; the line above HR decides it: the BH (HR's manager). The Founder is not HR's direct manager
-- (round 2, QA D-4), so is refused.
insert into public.leave_requests (id, person_id, from_date, to_date, kind, reason) values
  ('21200000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000011', '2027-01-08', '2027-01-08', 'casual', 'Errand');
select is(pg_temp.matrix($q$ update public.leave_requests set status = 'approved' where id = '21200000-0000-4000-8000-000000000003' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 42501 0 0 0'), 'self-approval: HR cannot approve their own leave (LR3); the BH can (the Founder no longer, D-4) (P2-T11: the Founder too)');
-- The requester never changes (column grants without person_id): HR cannot hand LR3 to Talent, whom
-- HR manages, and approve it in the same statement. The privilege check refuses everyone, whatever rows
-- they reach.
select is(pg_temp.matrix($q$ update public.leave_requests set person_id = 'a0000000-0000-4000-8000-000000000012', status = 'approved'
    where id = '21200000-0000-4000-8000-000000000003' $q$),
  pg_temp.everyone('42501'), 'self-approval: nobody moves a leave to another person (person_id is not updatable)');

-- HQ1 (emp), HQ2 (exec): self, HR, Founder, BH.
select is(pg_temp.matrix('select 1 from public.hr_requests'),
  pg_temp.want('2 2 0 0 0 1 0 0 0 1 2 0 0 0'), 'hr_requests: self, HR, Founder, BH');
select is(pg_temp.matrix('select summary from public.hr_requests'), pg_temp.everyone('42501'),
  'hr_requests: summary is not selectable on the table (pii)');
select is(pg_temp.matrix('select 1 from public.hr_requests_public where summary is not null'),
  pg_temp.want('2 2 0 0 0 1 0 0 0 1 2 0 0 0'), 'hr_requests_public: summary for the person and HR only (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.hr_requests (person_id, summary) values (public.current_person_id(), 'x') returning id $q$),
  pg_temp.everyone('1'), 'hr_requests insert: everyone for themself');
select is(pg_temp.matrix($q$ insert into public.hr_requests (person_id, summary) values ('a0000000-0000-4000-8000-000000000010', 'x') returning id $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501'),
  'hr_requests insert for the Employee: only the Employee');
select is(pg_temp.matrix($q$ update public.hr_requests set status = 'open' where id = '21300000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 1 1 0 0 0'), 'hr_requests update (HQ1, still open): the person and HR (P2-T11: the Founder and the Business Head too)');
-- No self-approval: filed only as open; on their own row a person sets only open or cancelled.
select is(pg_temp.matrix($q$ insert into public.hr_requests (person_id, summary, status) values (public.current_person_id(), 'x', 'resolved') returning id $q$),
  pg_temp.everyone('42501'), 'self-approval: an HR request is filed only as open');
select is(pg_temp.matrix($q$ update public.hr_requests set status = 'resolved' where id = '21300000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 42501 1 0 0 0'), 'hr_requests update (HQ1) to resolved: HR; not the Employee (own) (P2-T11: the Founder and the Business Head too)');
-- HQ3: HR's own request (inserted here, after the reads above). HR resolves every request but their own.
insert into public.hr_requests (id, person_id, summary) values
  ('21300000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000011', 'Laptop upgrade');
select is(pg_temp.matrix($q$ update public.hr_requests set status = 'resolved' where id = '21300000-0000-4000-8000-000000000003' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 42501 0 0 0'), 'self-approval: HR cannot resolve their own HR request (HQ3) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.hr_requests set person_id = 'a0000000-0000-4000-8000-000000000012', status = 'resolved'
    where id = '21300000-0000-4000-8000-000000000003' $q$),
  pg_temp.everyone('42501'), 'self-approval: nobody moves an HR request to another person (person_id is not updatable)');

-- =====================================================================================================
-- Onboarding
-- =====================================================================================================
-- OB1 (emp, it): hr; emp's line (emp, tl, dmh, bh, founder); the Portal Admin (it). OB2 (talent, owner
-- fin): hr; talent's line (talent, bh, founder); fin (owner).
select is(pg_temp.matrix('select 1 from public.employee_onboarding_items'),
  pg_temp.want('2 2 1 0 0 0 0 0 1 1 2 1 1 1'), 'employee_onboarding_items: joiner, line, HR, owner, Portal Admin for it');
select is(pg_temp.matrix($q$ insert into public.employee_onboarding_items (person_id, item, category)
    values ('a0000000-0000-4000-8000-000000000010', 'Email', 'it') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501'), 'employee_onboarding_items insert: HR (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.employee_onboarding_items set done_at = now() where id = '21400000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 0 0 1'), 'employee_onboarding_items update (OB1, it): HR, the Portal Admin (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.employee_onboarding_items set done_at = now() where id = '21400000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 0 1 0'), 'employee_onboarding_items update (OB2): HR, the owner (P2-T11: the Founder and the Business Head too)');

select is(pg_temp.matrix('select 1 from public.policy_acknowledgements'),
  pg_temp.want('2 2 0 0 0 0 0 0 0 1 2 0 0 1'), 'policy_acknowledgements: the employee and HR (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.policy_acknowledgements (person_id, policy, assigned_on)
    values ('a0000000-0000-4000-8000-000000000010', 'IT policy', '2026-12-22') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501'), 'policy_acknowledgements insert: HR (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.policy_acknowledgements set acknowledged_at = now() where id = '21500000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 0 0 1 42501 0 0 0'), 'policy_acknowledgements update: only the employee acknowledges, not HR for them (P4-T06, spec @emp) (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');

select is(pg_temp.matrix($q$ insert into public.role_profiles (role, home_page, get_started_steps, joiner_items)
    values ('employee', '/x', '[]', '[]') $q$),
  pg_temp.everyone('42501'), 'role_profiles insert: nobody (one row per role is seeded)');
select is(pg_temp.matrix($q$ update public.role_profiles set home_page = home_page where role = 'employee' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 0 0 1'), 'role_profiles update: Founder, BH, HR; the Portal Admin (home_page only, spec @admin; P1-T04b round 3, QA D-4)');

-- JS1 draft: top, hr. JS2 created, manager TL: top, hr, tl. JS3 created, manager the Employee (not a
-- manager role, R1): top, hr.
select is(pg_temp.matrix('select 1 from public.joiner_setups'),
  pg_temp.want('3 3 0 0 0 0 0 0 1 0 3 0 0 0'), 'joiner_setups: HR, Founder, BH; the planned manager after Create');
select is(pg_temp.matrix('select draft from public.joiner_setups'), pg_temp.everyone('42501'),
  'joiner_setups: the private draft step is not selectable on the table');
select is(pg_temp.matrix('select 1 from public.joiner_setups_public where draft is not null'),
  pg_temp.want('3 3 0 0 0 0 0 0 0 0 3 0 0 0'), 'joiner_setups_public: the private step for HR only (BUILD_PLAN P1-T04) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.joiner_setups (work_email, full_name) values ('new.joiner4@kigantoglobal.test', 'New Joiner Four') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501'), 'joiner_setups insert: HR (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.joiner_setups set step = 2 where id = '21600000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 0 0 0'), 'joiner_setups update: HR (P2-T11: the Founder and the Business Head too)');

-- SR1 (emp, approver AM): top, hr; am (approver); tl, dmh (above emp). SR2 (exec, approver HoS): top,
-- hr; hos (approver and above).
select is(pg_temp.matrix('select 1 from public.setup_requests'),
  pg_temp.want('2 2 1 0 1 0 0 1 1 0 2 0 0 0'), 'setup_requests: HR, top, the approver, the person''s line');
select is(pg_temp.matrix($q$ insert into public.setup_requests (person_id, kind, scope_id, approver_id)
    values ('a0000000-0000-4000-8000-000000000010', 'brand_member', 'b0000000-0000-4000-8000-000000000002',
            'a0000000-0000-4000-8000-000000000008') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501'), 'setup_requests insert: HR (P2-T11: the Founder and the Business Head too)');
-- No self-approval: HR files every setup request (no requester column), so a direct write keeps it
-- pending; the approver decides through the approval RPC (P1-T04b).
select is(pg_temp.matrix($q$ insert into public.setup_requests (person_id, kind, scope_id, approver_id, status)
    values ('a0000000-0000-4000-8000-000000000010', 'brand_member', 'b0000000-0000-4000-8000-000000000002',
            'a0000000-0000-4000-8000-000000000008', 'approved') returning id $q$),
  pg_temp.everyone('42501'), 'self-approval: a setup request is filed only as pending, by HR too');
select is(pg_temp.matrix($q$ update public.setup_requests set note = 'Starts Monday' where id = '21700000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 0 0 0'), 'setup_requests update (SR1, still pending): HR (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.setup_requests set status = 'approved' where id = '21700000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 0 0 0 42501 0 0 0'), 'self-approval: HR, who files SR1, cannot approve it (the approver decides through the RPC) (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');

-- =====================================================================================================
-- Sheets
-- =====================================================================================================
select is(pg_temp.matrix($q$ insert into public.sheet_templates (role, name) values ('employee', 'T04 template') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501'), 'sheet_templates insert: Founder, BH, HR');
select is(pg_temp.matrix($q$ update public.sheet_templates set active = active where id = (select min(id::text)::uuid from public.sheet_templates) $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 0 0 0'), 'sheet_templates update: Founder, BH, HR');
select is(pg_temp.matrix($q$ insert into public.sheet_template_columns (template_id, col_key, label, col_type, col_order)
    select min(id::text)::uuid, 't04_extra', 'Extra', 'text', 99 from public.sheet_templates returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501'), 'sheet_template_columns insert: Founder, BH, HR');
select is(pg_temp.matrix($q$ update public.sheet_template_columns set label = label where id = (select min(id::text)::uuid from public.sheet_template_columns) $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 0 0 0'), 'sheet_template_columns update: Founder, BH, HR');

-- WS1 (emp): top, hr, emp's line; the Portal Admin (status fields). WS2 (admin): top, hr, admin.
select is(pg_temp.matrix('select 1 from public.work_sheets'),
  pg_temp.want('2 2 1 0 0 0 0 0 1 1 2 0 0 2'), 'work_sheets: the person, line, HR, top; the Portal Admin reads status');
select is(pg_temp.matrix('select google_file_id from public.work_sheets'), pg_temp.everyone('42501'),
  'work_sheets: google_file_id is not selectable on the table');
select is(pg_temp.matrix('select url from public.work_sheets'), pg_temp.everyone('42501'),
  'work_sheets: url is not selectable on the table');
select is(pg_temp.matrix('select 1 from public.work_sheets_public where url is not null'),
  pg_temp.want('2 2 1 0 0 0 0 0 1 1 2 0 0 1'), 'work_sheets_public: the link for the person, line, HR, top; the Portal Admin only for their own');
select is(pg_temp.matrix($q$ insert into public.work_sheets (person_id, setup_by) values ('a0000000-0000-4000-8000-000000000006', 'hr') returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501'), 'work_sheets insert: HR (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.work_sheets set header_locked = false where id = '21800000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 0 0 0'), 'work_sheets update: HR (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix('select 1 from public.work_sheet_columns'),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 1 0 0 0'), 'work_sheet_columns: as the sheet''s person (not the Portal Admin)');
select is(pg_temp.matrix($q$ insert into public.work_sheet_columns (work_sheet_id, col_key, label, col_type, col_order)
    values ('21800000-0000-4000-8000-000000000001', 'notes', 'Notes', 'text', 2) returning id $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501'), 'work_sheet_columns insert: HR (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.work_sheet_columns set label = 'Hours worked' where id = '21810000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 0 0 0'), 'work_sheet_columns update: HR (P2-T11: the Founder and the Business Head too)');
-- WR1 (WS1, emp): top, hr, emp's line. WR2 (WS2, admin): top, hr, admin.
select is(pg_temp.matrix('select 1 from public.work_sheet_rows'),
  pg_temp.want('2 2 1 0 0 0 0 0 1 1 2 0 0 1'), 'work_sheet_rows: the sheet and the row''s person');
select is(pg_temp.matrix($q$ insert into public.work_sheet_rows (work_sheet_id, person_id, row_key, cells, read_at)
    values ('21800000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', '2026-12-22', '{}', now()) $q$),
  pg_temp.everyone('42501'), 'work_sheet_rows insert: the sheet sync only');
select is(pg_temp.matrix('update public.work_sheet_rows set status = status'), pg_temp.everyone('42501'), 'work_sheet_rows update: nobody (no UPDATE grant since P1-T07 round 2, security M-1: refused, not 0 rows)');

-- PS1 (emp): top, hr, emp's line. PS2 (hos): top, hr, hos.
select is(pg_temp.matrix('select 1 from public.person_setup_steps'),
  pg_temp.want('2 2 1 0 1 0 0 0 1 1 2 0 0 0'), 'person_setup_steps: the person, line, HR, top');
select is(pg_temp.matrix($q$ insert into public.person_setup_steps (person_id, step_code, label, link_path)
    values (public.current_person_id(), 't04_x', 'x', '/x') $q$),
  pg_temp.everyone('42501'), 'person_setup_steps insert: made at sign-up only');
select is(pg_temp.matrix($q$ update public.person_setup_steps set done_at = now() where id = '21900000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), 'person_setup_steps update: the person');

-- =====================================================================================================
create temp table mod (t text) on commit drop;
insert into mod values ('requisitions'), ('candidates'), ('leave_requests'), ('hr_requests'), ('employee_onboarding_items'),
  ('policy_acknowledgements'), ('role_profiles'), ('joiner_setups'), ('setup_requests'), ('sheet_templates'),
  ('sheet_template_columns'), ('work_sheets'), ('work_sheet_columns'), ('work_sheet_rows'), ('person_setup_steps');
select is(pg_temp.deletes(array(select t from mod)), pg_temp.each(array(select t from mod), ': ' || pg_temp.everyone('42501')),
  'delete: refused for all 14 on the 15 people tables (G-02)');

-- exit_on (P1-T06 round 2): access ends at the IST midnight after the last working day, whatever the
-- status. With exit_on today HR reads exactly what they read without it; with exit_on yesterday
-- (status unchanged, not exited) current_person_id() is null and they get nothing.
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000011', array(select t from mod) || array['candidates_public', 'leave_requests_public', 'hr_requests_public', 'joiner_setups_public', 'work_sheets_public'], 0),
          pg_temp.reads_of('a0000000-0000-4000-8000-000000000011', array(select t from mod) || array['candidates_public', 'leave_requests_public', 'hr_requests_public', 'joiner_setups_public', 'work_sheets_public']),
  'exit_on today (IST): HR keeps every read until their last working day ends');
select is(pg_temp.reads_on('a0000000-0000-4000-8000-000000000011', array(select t from mod) || array['candidates_public', 'leave_requests_public', 'hr_requests_public', 'joiner_setups_public', 'work_sheets_public'], -1),
          pg_temp.each(array(select t from mod) || array['candidates_public', 'leave_requests_public', 'hr_requests_public', 'joiner_setups_public', 'work_sheets_public'], ' 0'),
  'exit_on passed, status unchanged: HR reads nothing in every people table and view');
select is(pg_temp.run_on('a0000000-0000-4000-8000-000000000011', -1,
    $q$ insert into public.joiner_setups (work_email, full_name) values ('new.joiner6@kigantoglobal.test', 'x') $q$),
  '42501', 'exit_on passed: HR cannot write a joiner setup');

-- HR reads rows in all 15 tables and 5 views; once exited, nothing.
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000011';
select is(pg_temp.reads_of('a0000000-0000-4000-8000-000000000011', array(select t from mod)
            || array['candidates_public', 'leave_requests_public', 'hr_requests_public', 'joiner_setups_public', 'work_sheets_public']),
  pg_temp.each(array(select t from mod)
            || array['candidates_public', 'leave_requests_public', 'hr_requests_public', 'joiner_setups_public', 'work_sheets_public'], ' 0'),
  'exited HR: 0 rows in every people table and view');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.joiner_setups (work_email, full_name) values ('new.joiner5@kigantoglobal.test', 'x') $q$),
  '42501', 'exited HR: cannot write');

select * from finish();
rollback;

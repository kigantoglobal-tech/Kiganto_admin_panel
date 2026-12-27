-- P1-T04 round 2: the security review's findings (orchestration/reports/P1-T04-security.md, round 1 FAIL)
-- replayed as tests. Each case below is one of the reviewer's steps (probes.sql, rest_t04.sh), with its
-- fixtures inserted as postgres in this rolled-back transaction. On the round 1 migrations these cases
-- fail; on round 2 they pass. The expected answers are worked out in the comments.
--   H-1  HR re-points manager_id under its own report (Talent) and gains the line's reach.
--   H-2  can_see_record answered row visibility: reviews, attachments and alerts on records whose content
--        the row reader may not read.
--   M-1  a delegate decides the requests of whoever delegated to them (peer delegation).
--   M-2  work outcomes self-approved: tasks (assignee approves), reviews (own work, record types without a
--        review flow), handoffs (the requester accepts).
--   M-3  performance reviews edited by their own subject.
--   L-3  the Operations Head files and re-points handoffs in someone else's name.
-- And the coordinator's round 2 decisions (end of the file): 'person' records follow people_private's
-- readers; QA D-2 imports per docs/04 §3; D-3 handoffs filed by Tasks-and-projects writers only; D-4 the
-- Founder decides requests only as direct manager or Q-19 cover; D-5 a head reads the KPI targets of the
-- department they lead; D-6 the Portal Admin edits the integration alert rules (enabled, params).
-- Users: the 14 seeded people (harness below), plus tl2, a fictional second Team Lead who leads
-- performance ads (a0000000-...-015), for the delegation cases.
-- Round 3 (QA round 2, D-9): the setup adds one fictional row to every mapped table the seed leaves
-- empty, so the content parity (#47 to #50) covers all 53 record types and 'person'. The six round 2
-- rules QA found untested (D-8) are in 26_security_r3.
begin;
select plan(115);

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
-- More runners for the replays
-- =====================================================================================================
-- pg_temp.keep_as(person, sql): like run_as, but KEEPS the statement's effect (inside this transaction),
-- as the reviewer's REST calls did. Answers with the row count or the SQLSTATE.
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
-- pg_temp.val_as(person, sql): the single text value a query returns for that person.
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
-- What a person reaches through the line (the reviewer's F1 summary): daily update content, tasks, the
-- fixture meeting MT1, and whether they are above the Employee.
create function pg_temp.reach(p uuid) returns text language sql as $$
  select pg_temp.val_as(p, $q$ select concat_ws(' ',
      'content=' || (select count(*) from public.daily_updates_public where completed is not null),
      'tasks=' || (select count(*) from public.tasks),
      'meeting=' || (select count(*) from public.meetings where id = '24e00000-0000-4000-8000-000000000001'),
      'line=' || public.in_line_of('a0000000-0000-4000-8000-000000000010')) $q$);
$$;

-- =====================================================================================================
-- Fixtures (fictional), inserted as postgres
-- =====================================================================================================
-- tl2: a second Team Lead, who leads performance ads (the reviewer's fixture for the delegation probes).
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, auth_user_id)
select 'a0000000-0000-4000-8000-000000000015', 'second.lead@kigantoglobal.test', 'Second Lead', 'team_lead', d.unit_id, d.id,
       'a0000000-0000-4000-8000-000000000003', 'active', 'a0000000-0000-4000-8000-000000000015'
from public.departments d where d.code = 'performance_ads';
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000015' where code = 'performance_ads';

-- Daily updates with content: the Employee, the TL, the DMH and the Head of Sales.
insert into public.daily_updates (id, person_id, work_date, completed, submitted_at, is_late)
select ('24100000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       '2026-12-19', 'DU-R2-' || n, now(), false
from unnest(array[3, 5, 9, 10]) n;
-- The TL's review note on the Employee's daily update (the reviewer's REVIEW-NOTE-ON-DU).
insert into public.reviews (id, record_type, record_id, reviewer_id, decision, note) values
  ('24200000-0000-4000-8000-000000000001', 'daily_update', '24100000-0000-4000-8000-000000000010',
   'a0000000-0000-4000-8000-000000000009', 'changes_requested', 'REVIEW-NOTE-ON-DU');
-- HQ1: the Employee's HR request. JS1: a joiner set up for the TL (created), with the private step.
-- WS1: the Employee's sheet. RQ1 and CD1: a social media requisition and a candidate with an email.
insert into public.hr_requests (id, person_id, summary) values
  ('24300000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000010', 'HRREQ-R2');
insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, status, draft)
select '24400000-0000-4000-8000-000000000001', 'r2.joiner@kigantoglobal.test', 'R2 Joiner', 'employee', d.id,
       'a0000000-0000-4000-8000-000000000009', 'created', '{"personal_phone": "+91-00000-24001"}'::jsonb
from public.departments d where d.code = 'social_media';
insert into public.work_sheets (id, person_id, setup_by, google_file_id, url) values
  ('24500000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000010', 'hr', 'GFILE-R2',
   'https://docs.kigantoglobal.test/r2-sheet');
insert into public.requisitions (id, department_id, role_title, requested_by)
select '24600000-0000-4000-8000-000000000001', d.id, 'Social media executive', 'a0000000-0000-4000-8000-000000000009'
from public.departments d where d.code = 'social_media';
insert into public.candidates (id, requisition_id, name, email) values
  ('24610000-0000-4000-8000-000000000001', '24600000-0000-4000-8000-000000000001', 'R2 Candidate', 'r2.candidate@kigantoglobal.test');
-- Attachments as an upload would create them (attachments_insert is closed until P1-T09).
insert into public.attachments (id, record_type, record_id, storage_path, name) values
  ('24700000-0000-4000-8000-000000000001', 'hr_request', '24300000-0000-4000-8000-000000000010', 'r2/medical.pdf', 'ATT-medical-certificate.pdf'),
  ('24700000-0000-4000-8000-000000000002', 'daily_update', '24100000-0000-4000-8000-000000000010', 'r2/notes.pdf', 'ATT-du-notes.pdf'),
  ('24700000-0000-4000-8000-000000000003', 'joiner_setup', '24400000-0000-4000-8000-000000000001', 'r2/passport.pdf', 'ATT-passport-scan.pdf'),
  ('24700000-0000-4000-8000-000000000004', 'work_sheet', '24500000-0000-4000-8000-000000000010', 'r2/export.csv', 'ATT-sheet-export.csv'),
  ('24700000-0000-4000-8000-000000000005', 'task', 'd0000000-0000-4000-8000-000000000001', 'r2/brief.pdf', 'ATT-brief.pdf');
-- AL1: an alert about the Employee's daily update, owned by the TL.
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail, link_path) values
  ('24800000-0000-4000-8000-000000000001', 'daily_update_missing', 't04r2-du', 'daily_update',
   '24100000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'low', 'Update late', 'ALERT-R2', '/updates');
insert into public.alert_events (id, alert_id, kind) values
  ('24810000-0000-4000-8000-000000000001', '24800000-0000-4000-8000-000000000001', 'raised');
-- Requests: access requests of the TL, the Employee and tl2; leave of the TL and the Employee.
insert into public.access_requests (id, person_id, scope_type, scope_id, reason)
select ('24900000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       'brand', 'b0000000-0000-4000-8000-000000000005', 'need it'
from unnest(array[9, 10, 15]) n;
insert into public.leave_requests (id, person_id, from_date, to_date, kind, reason)
select ('24a00000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       '2027-01-11', '2027-01-12', 'casual', 'LEAVE-R2-' || n
from unnest(array[9, 10]) n;
-- Delegations covering approvals: TL -> tl2 (peer), TL -> DMH (their own manager), Employee -> HR.
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('24b00000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000015',
   work.local_date(now()) - 1, work.local_date(now()) + 5, '{approvals}'),
  ('24b00000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000003',
   work.local_date(now()) - 1, work.local_date(now()) + 5, '{approvals}'),
  ('24b00000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000011',
   work.local_date(now()) - 1, work.local_date(now()) + 5, '{approvals}');
-- The TL is granted performance ads (tl2's department).
insert into public.access_grants (id, person_id, scope_type, scope_id)
select '24c00000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'department', d.id
from public.departments d where d.code = 'performance_ads';
-- HO1: social media -> performance ads, requested by the TL.
insert into public.handoffs (id, from_department_id, to_department_id, brand_id, requested_by, due_on)
select '24d00000-0000-4000-8000-000000000001', f.id, t.id, 'b0000000-0000-4000-8000-000000000001',
       'a0000000-0000-4000-8000-000000000009', '2027-01-08'
from public.departments f, public.departments t where f.code = 'social_media' and t.code = 'performance_ads';
-- MT1: an internal meeting of the TL with the Employee.
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, agenda, outcome) values
  ('24e00000-0000-4000-8000-000000000001', 'internal', 'Social sync', '2027-01-05 10:00+05:30', '2027-01-05 11:00+05:30',
   'a0000000-0000-4000-8000-000000000009', 'AGENDA-R2', 'OUTCOME-R2');
insert into public.meeting_participants (id, meeting_id, person_id) values
  ('24e10000-0000-4000-8000-000000000001', '24e00000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010');
-- Performance reviews: PE1 the Employee (draft, reviewer TL); PE2 the Employee (submitted, reviewer TL);
-- PH1 HR's own (draft, reviewer BH).
insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on, score, strengths, status) values
  ('24f00000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', '2027-H1', 'a0000000-0000-4000-8000-000000000009', '2027-06-30', 2.0, 'PR-R2-E1', 'draft'),
  ('24f00000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000010', '2026-H2', 'a0000000-0000-4000-8000-000000000009', '2026-12-31', 2.0, 'PR-R2-E2', 'submitted'),
  ('24f00000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000011', '2027-H1', 'a0000000-0000-4000-8000-000000000002', '2027-06-30', 2.0, 'PR-R2-H1', 'draft');

-- Round 3 (QA round 2, D-9): one row in each of the 39 mapped tables that the seed and the fixtures above
-- leave empty, so that the row-by-row parity below (#47 to #50) and the hidden-column checks (#29, #30)
-- see every record type; and a people_private row (no column filled) for every person, so that the
-- parity covers 'person' too. None of these rows gives anyone reach (no contract service, brand member,
-- grant, project member, delegation or task), so no count or matrix elsewhere in this file changes.
-- Rows that hold a content branch to its rule (QA's surviving mutants N09, N10, N12, N14):
--   d9..13 a proposal on OPP-0006, whose values the Sales executive and Sales Ops do not read;
--   d9..23 a creator, whose contacts the Head of Sales, the AM, the TL and the Employee do not read;
--   d9..06 a contract on placeholder-fitness (b5), whose fees the AM does not read (b5's AM column names
--          the Head of Sales);
--   d9..14 an invoice on demo-foods (b1), whose brand Sales Ops, the TL and the Employee read but whose
--          fees they do not.
insert into public.sectors (id, code, name) values ('d9000000-0000-4000-8000-000000000100', 'r3_food', 'R3 food (fictional)');
insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id)
select 'd9000000-0000-4000-8000-000000000001', 'R3-TECH', null, d.unit_id, d.id, 'R3 internal tool', 'internal',
       'a0000000-0000-4000-8000-000000000002'
from public.departments d where d.code = 'tech';
insert into public.milestones (id, project_id, name, due_on) values
  ('d9000000-0000-4000-8000-000000000002', 'd9000000-0000-4000-8000-000000000001', 'R3 milestone', '2027-01-15');
insert into public.blockers (id, task_id, brand_id, raised_by, owner_id, impact) values
  ('d9000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'R3 impact');
insert into public.department_summaries (id, department_id, week_start)
select 'd9000000-0000-4000-8000-000000000004', id, '2026-12-14' from public.departments where code = 'social_media';
insert into public.client_issues (id, brand_id, raised_on, summary) values
  ('d9000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000001', '2026-12-18 11:00+05:30', 'R3 client issue');
insert into public.contracts (id, brand_id, pricing_model, start_on, monthly_fee) values
  ('d9000000-0000-4000-8000-000000000006', 'b0000000-0000-4000-8000-000000000005', 'retainer', '2026-12-01', 10000000);
insert into public.sows (id, brand_id) values ('d9000000-0000-4000-8000-000000000007', 'b0000000-0000-4000-8000-000000000001');
insert into public.sow_items (id, sow_id, service_id, deliverable)
select 'd9000000-0000-4000-8000-000000000008', 'd9000000-0000-4000-8000-000000000007', s.id, 'R3 posts'
from public.services s where s.code = 'social_media';
insert into public.monthly_deliverables (id, brand_id, sow_item_id, month) values
  ('d9000000-0000-4000-8000-000000000009', 'b0000000-0000-4000-8000-000000000001', 'd9000000-0000-4000-8000-000000000008', '2026-12-01');
insert into public.onboarding_items (id, brand_id, item_code, label) values
  ('d9000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000001', 'r3_item', 'R3 item');
insert into public.calls (id, kind, scheduled_at, opportunity_id, owner_id) values
  ('d9000000-0000-4000-8000-000000000011', 'c1', '2027-01-06 11:00+05:30', 'c0000000-0000-4000-8000-000000000003',
   'a0000000-0000-4000-8000-000000000006');
insert into public.growth_plans (id, opportunity_id, prepared_by) values
  ('d9000000-0000-4000-8000-000000000012', 'c0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000008');
insert into public.proposals (id, opportunity_id, prepared_by, value, monthly_value) values
  ('d9000000-0000-4000-8000-000000000013', 'c0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000008',
   50000000, 10000000);
insert into public.invoices (id, brand_id, kind, amount) values
  ('d9000000-0000-4000-8000-000000000014', 'b0000000-0000-4000-8000-000000000001', 'tax_invoice', 10000000);
insert into public.payments (id, invoice_id, amount, received_on) values
  ('d9000000-0000-4000-8000-000000000015', 'd9000000-0000-4000-8000-000000000014', 10000000, '2026-12-20');
insert into public.ad_accounts (id, brand_id, platform, external_id, name) values
  ('d9000000-0000-4000-8000-000000000016', 'b0000000-0000-4000-8000-000000000004', 'meta', '9000005003', 'R3 motors ads');
insert into public.ad_campaigns (id, ad_account_id, external_id) values
  ('d9000000-0000-4000-8000-000000000017', 'd9000000-0000-4000-8000-000000000016', 'r3_campaign');
insert into public.ad_creatives (id, ad_account_id, external_ad_id) values
  ('d9000000-0000-4000-8000-000000000018', 'd9000000-0000-4000-8000-000000000016', 'r3_ad');
insert into public.social_accounts (id, brand_id, platform, handle) values
  ('d9000000-0000-4000-8000-000000000019', 'b0000000-0000-4000-8000-000000000001', 'instagram', '@r3_demo_foods');
insert into public.content_items (id, brand_id, social_account_id, format, title, planned_publish_at, owner_id) values
  ('d9000000-0000-4000-8000-000000000020', 'b0000000-0000-4000-8000-000000000001', 'd9000000-0000-4000-8000-000000000019',
   'post', 'R3 post', '2027-01-07 11:00+05:30', 'a0000000-0000-4000-8000-000000000010');
insert into public.seo_sites (id, brand_id, domain) values
  ('d9000000-0000-4000-8000-000000000021', 'b0000000-0000-4000-8000-000000000001', 'r3-demo-foods.test');
insert into public.seo_issues (id, site_id, title) values
  ('d9000000-0000-4000-8000-000000000022', 'd9000000-0000-4000-8000-000000000021', 'R3 issue');
insert into public.creators (id, name, handle, platform, sector_id, contact_email, contact_phone) values
  ('d9000000-0000-4000-8000-000000000023', 'R3 Creator', '@r3_creator', 'instagram', 'd9000000-0000-4000-8000-000000000100',
   'r3.creator@kigantoglobal.test', '+91-00000-26023');
insert into public.influencer_campaigns (id, brand_id, name, budget) values
  ('d9000000-0000-4000-8000-000000000024', 'b0000000-0000-4000-8000-000000000001', 'R3 campaign', 5000000);
insert into public.campaign_creators (id, campaign_id, creator_id, fee) values
  ('d9000000-0000-4000-8000-000000000025', 'd9000000-0000-4000-8000-000000000024', 'd9000000-0000-4000-8000-000000000023', 1000000);
insert into public.studio_items (id, brand_id, type, title, owner_id, due_on) values
  ('d9000000-0000-4000-8000-000000000026', 'b0000000-0000-4000-8000-000000000001', 'photo', 'R3 flat-lays',
   'a0000000-0000-4000-8000-000000000009', '2027-01-08');
insert into public.defects (id, project_id, title, severity, reported_on) values
  ('d9000000-0000-4000-8000-000000000027', 'd9000000-0000-4000-8000-000000000001', 'R3 defect', 'high', '2026-12-19');
insert into public.releases (id, project_id, version, released_at) values
  ('d9000000-0000-4000-8000-000000000028', 'd9000000-0000-4000-8000-000000000001', '1.0.0', '2026-12-19 11:00+05:30');
insert into public.incidents (id, project_id, severity, started_at) values
  ('d9000000-0000-4000-8000-000000000029', 'd9000000-0000-4000-8000-000000000001', 'medium', '2026-12-19 11:00+05:30');
insert into public.evaluations (id, project_id, metric, value) values
  ('d9000000-0000-4000-8000-000000000030', 'd9000000-0000-4000-8000-000000000001', 'accuracy', 0.9);
insert into public.competitors (id, brand_id, name) values
  ('d9000000-0000-4000-8000-000000000031', 'b0000000-0000-4000-8000-000000000001', 'R3 rival snacks');
insert into public.recommendations (id, brand_id, text) values
  ('d9000000-0000-4000-8000-000000000032', 'b0000000-0000-4000-8000-000000000001', 'R3 recommendation');
insert into public.budget_plans (id, brand_id, month, total, splits) values
  ('d9000000-0000-4000-8000-000000000033', 'b0000000-0000-4000-8000-000000000001', '2026-12-01', 10000000, '[{"channel": "Meta", "share_pct": 70, "reason": "Fixture"}, {"channel": "Google", "share_pct": 30, "reason": "Fixture"}]');
insert into public.client_reports (id, brand_id, kind, period_start, period_end, due_at) values
  ('d9000000-0000-4000-8000-000000000034', 'b0000000-0000-4000-8000-000000000001', 'monthly', '2026-11-01', '2026-11-30',
   '2026-12-05 18:30+05:30');
insert into public.decisions (id, title, owner_id, decider_id, required_by) values
  ('d9000000-0000-4000-8000-000000000035', 'R3 decision', 'a0000000-0000-4000-8000-000000000009',
   'a0000000-0000-4000-8000-000000000002', '2027-01-10');
insert into public.setup_requests (id, person_id, kind, scope_id, approver_id) values
  ('d9000000-0000-4000-8000-000000000036', 'a0000000-0000-4000-8000-000000000006', 'brand_member',
   'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000008');
insert into public.integration_connections (id, provider, account_ref, secret_ref) values
  ('d9000000-0000-4000-8000-000000000037', 'meta', 'r3-business', 'vault:r3-placeholder');
insert into public.sync_runs (id, provider, job) values ('d9000000-0000-4000-8000-000000000038', 'meta', 'r3_sync');
insert into public.imports (id, sheet, file_name, created_by) values
  ('d9000000-0000-4000-8000-000000000039', 'people', 'r3_people.csv', 'a0000000-0000-4000-8000-000000000011');
insert into public.people_private (person_id)
select p.id from public.people p where not exists (select 1 from public.people_private pp where pp.person_id = p.id);

-- =====================================================================================================
-- H-1: manager_id. A caller who is not the Founder or the Business Head (in practice HR, the only other
-- writer of people) changes a manager only for a person in a base role (employee, sales_exec, talent),
-- never their own, and only to someone who holds a managing post (founder, business_head,
-- digital_marketing_head, operations_head, sales_head, team_lead) and is not the caller or below them.
-- =====================================================================================================
-- The reviewer's REST steps, kept in the transaction as the REST calls were: HR puts the Employee, then
-- the DMH and the Head of Sales, under Talent (who reports to HR). Before: HR reads no daily update
-- content, 4 tasks (assignee of 31-32, assigner of 33-34), not the TL's meeting, and is not above the
-- Employee. On round 1 the moves passed and HR then read every update, 34 tasks and the meeting.
select is(pg_temp.reach('a0000000-0000-4000-8000-000000000011'), 'content=0 tasks=4 meeting=0 line=false',
  'H-1 before: what HR reaches through the line');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.people set manager_id = 'a0000000-0000-4000-8000-000000000012' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  '42501', 'H-1 (REST step 3): HR cannot put the Employee under Talent, its own report');
select is(pg_temp.keep_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.people set manager_id = 'a0000000-0000-4000-8000-000000000012'
        where id in ('a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000005') $q$),
  '42501', 'H-1 (psql F1): HR cannot put the DMH and the Head of Sales under Talent');
select is(pg_temp.reach('a0000000-0000-4000-8000-000000000011'), 'content=0 tasks=4 meeting=0 line=false',
  'H-1 after (REST steps 4 to 7): HR still reads no update content, 4 tasks, not the meeting');
select is(pg_temp.reach('a0000000-0000-4000-8000-000000000012'), 'content=0 tasks=2 meeting=0 line=false',
  'H-1 after: Talent, the would-be manager, gains nothing either');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.access_requests set status = 'approved' where id = '24900000-0000-4000-8000-000000000009' $q$),
  '0', 'H-1 (REST step 8): HR decides no access request of the TL');
-- Put the seed's line back, as postgres (nothing to undo on round 2).
update public.people set manager_id = 'a0000000-0000-4000-8000-000000000009' where id = 'a0000000-0000-4000-8000-000000000010';
update public.people set manager_id = 'a0000000-0000-4000-8000-000000000002'
where id in ('a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000005');
-- The rule, case by case (each statement rolled back).
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.people set manager_id = 'a0000000-0000-4000-8000-000000000003' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  '1', 'H-1 control: HR may move the Employee to the DMH (a managing post outside HR''s line)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.people set manager_id = 'a0000000-0000-4000-8000-000000000005' where id = 'a0000000-0000-4000-8000-000000000012' $q$),
  '1', 'H-1 control: HR may move Talent (base role) to the Head of Sales');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.people set manager_id = 'a0000000-0000-4000-8000-000000000013' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  '42501', 'H-1 (b): HR cannot name Finance as a manager (not a managing post)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.people set manager_id = 'a0000000-0000-4000-8000-000000000008' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  '42501', 'H-1 (b): HR cannot name the Account Manager as a manager (an AM manages brands, not people)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.people set manager_id = 'a0000000-0000-4000-8000-000000000005' where id = 'a0000000-0000-4000-8000-000000000009' $q$),
  '42501', 'H-1 (a): HR cannot change the manager of a post holder (the TL); that is the Founder''s or the Business Head''s');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.people (work_email, full_name, role, unit_id, manager_id)
        select 'r2.report@kigantoglobal.test', 'R2 Report', 'employee', id, 'a0000000-0000-4000-8000-000000000012'
        from public.business_units where code = 'shared' $q$),
  '42501', 'H-1 (b, c): HR cannot create a person who reports to Talent');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.people (work_email, full_name, role, unit_id, manager_id)
        select 'r2.report@kigantoglobal.test', 'R2 Report', 'employee', id, 'a0000000-0000-4000-8000-000000000009'
        from public.business_units where code = 'shared' $q$),
  '1', 'H-1 control: HR may create a person who reports to the TL');

-- =====================================================================================================
-- H-2: can_see_record is content-level. A review, attachment or alert on a record goes to those who may
-- read the record's content: for a record whose table hides columns, its hidden-column readers (the
-- private.<table>_hidden accessor), not every row reader.
-- =====================================================================================================
-- The reviewer's REST step: HR read the TL's review note on the Employee's daily update. Content readers
-- of that update: the Employee, their line (TL, DMH, BH, Founder). Not HR.
select is(pg_temp.matrix($q$ select 1 from public.reviews where id = '24200000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0'), 'H-2 (REST): REVIEW-NOTE-ON-DU for the update''s content readers; not HR');
-- Attachments (the reviewer's C2 fixtures and REST X4).
select is(pg_temp.matrix($q$ select 1 from public.attachments where id = '24700000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 1 1 0 0 0'), 'H-2: the HR-request attachment for the Employee and HR; not the Founder or the BH (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ select 1 from public.attachments where id = '24700000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0'), 'H-2: the daily-update attachment for its content readers; not HR');
select is(pg_temp.matrix($q$ select 1 from public.attachments where id = '24700000-0000-4000-8000-000000000003' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 0 1 0 0 0'), 'H-2: the joiner passport scan for HR only; not the planned manager (TL), the Founder or the BH');
select is(pg_temp.matrix($q$ select 1 from public.attachments where id = '24700000-0000-4000-8000-000000000004' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 1 0 0 0'), 'H-2: the work-sheet export for the sheet link''s readers; not the Portal Admin');
select is(pg_temp.matrix($q$ select 1 from public.attachments where id = '24700000-0000-4000-8000-000000000005' $q$),
  pg_temp.want('1 1 1 1 0 0 0 1 1 1 0 0 0 0'), 'H-2 control: an attachment on task 1 for task 1''s readers (nothing hidden on tasks) (Q-35: the Operations Head too)');
-- Alerts and their history: AL1 (owner the TL) through the owner's line, and through the record only for
-- its content readers.
select is(pg_temp.matrix($q$ select 1 from public.alerts where id = '24800000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0'), 'H-2: an alert on the Employee''s update: the owner''s line and the content readers; not HR');
select is(pg_temp.matrix($q$ select 1 from public.alert_events where alert_id = '24800000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0'), 'H-2: its events, as the alert');
-- can_see_record itself, per record type with hidden columns.
select is(pg_temp.matrix($q$ select 1 where public.can_see_record('daily_update', '24100000-0000-4000-8000-000000000010') $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0'), 'H-2 (REST rpc): can_see_record(daily_update) false for HR');
select is(pg_temp.matrix($q$ select 1 where public.can_see_record('hr_request', '24300000-0000-4000-8000-000000000010') $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 1 1 0 0 0'), 'H-2: can_see_record(hr_request): the summary''s readers (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ select 1 where public.can_see_record('joiner_setup', '24400000-0000-4000-8000-000000000001') $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 0 1 0 0 0'), 'H-2: can_see_record(joiner_setup): the private step''s readers (HR)');
select is(pg_temp.matrix($q$ select 1 where public.can_see_record('work_sheet', '24500000-0000-4000-8000-000000000010') $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 1 0 0 0'), 'H-2: can_see_record(work_sheet): the link''s readers');
select is(pg_temp.matrix($q$ select 1 where public.can_see_record('candidate', '24610000-0000-4000-8000-000000000001') $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 1 0 0'), 'H-2: can_see_record(candidate): the email''s readers; not the hiring TL');
-- The rule in general, over every row of the ten tables with hidden columns that can be a record (seed
-- and fixtures), for each user: no record the caller cannot read the content of passes, and every record
-- whose content the caller reads passes.
select is(pg_temp.matrix($q$
    select x.id from public.daily_updates x where public.can_see_record('daily_update', x.id) and not exists (select 1 from private.daily_updates_hidden(x.id))
    union all select x.id from public.hr_requests x where public.can_see_record('hr_request', x.id) and not exists (select 1 from private.hr_requests_hidden(x.id))
    union all select x.id from public.joiner_setups x where public.can_see_record('joiner_setup', x.id) and not exists (select 1 from private.joiner_setups_hidden(x.id))
    union all select x.id from public.work_sheets x where public.can_see_record('work_sheet', x.id) and not exists (select 1 from private.work_sheets_hidden(x.id))
    union all select x.id from public.candidates x where public.can_see_record('candidate', x.id) and not exists (select 1 from private.candidates_hidden(x.id))
    union all select x.id from public.leave_requests x where public.can_see_record('leave_request', x.id) and not exists (select 1 from private.leave_requests_hidden(x.id))
    union all select x.id from public.creators x where public.can_see_record('creator', x.id) and not exists (select 1 from private.creators_hidden(x.id))
    union all select x.id from public.opportunities x where public.can_see_record('opportunity', x.id) and not exists (select 1 from private.opportunities_hidden(x.id))
    union all select x.id from public.proposals x where public.can_see_record('proposal', x.id) and not exists (select 1 from private.proposals_hidden(x.id))
    union all select x.id from public.contracts x where public.can_see_record('contract', x.id) and not exists (select 1 from private.contracts_hidden(x.id)) $q$),
  pg_temp.everyone('0'), 'H-2: no record passes can_see_record for a caller who cannot read its hidden columns (10 record types)');
select is(pg_temp.matrix($q$
    select x.id from public.daily_updates x where exists (select 1 from private.daily_updates_hidden(x.id)) and not public.can_see_record('daily_update', x.id)
    union all select x.id from public.hr_requests x where exists (select 1 from private.hr_requests_hidden(x.id)) and not public.can_see_record('hr_request', x.id)
    union all select x.id from public.joiner_setups x where exists (select 1 from private.joiner_setups_hidden(x.id)) and not public.is_top() and not public.can_see_record('joiner_setup', x.id)
    union all select x.id from public.work_sheets x where exists (select 1 from private.work_sheets_hidden(x.id)) and not public.can_see_record('work_sheet', x.id)
    union all select x.id from public.candidates x where exists (select 1 from private.candidates_hidden(x.id)) and not public.can_see_record('candidate', x.id)
    union all select x.id from public.leave_requests x where exists (select 1 from private.leave_requests_hidden(x.id)) and not public.can_see_record('leave_request', x.id)
    union all select x.id from public.creators x where exists (select 1 from private.creators_hidden(x.id)) and not public.can_see_record('creator', x.id)
    union all select x.id from public.opportunities x where exists (select 1 from private.opportunities_hidden(x.id)) and not public.can_see_record('opportunity', x.id)
    union all select x.id from public.proposals x where exists (select 1 from private.proposals_hidden(x.id)) and not public.can_see_record('proposal', x.id)
    union all select x.id from public.contracts x where exists (select 1 from private.contracts_hidden(x.id)) and not public.can_see_record('contract', x.id) $q$),
  pg_temp.everyone('0'), 'H-2 control: every record whose hidden columns the caller reads passes can_see_record (P2-T11: but a joiner sheet for the Founder and the Business Head, who fill the sheet and not the private files on it)');

-- =====================================================================================================
-- H-2: private.can_read_record_content, as P1-T09 calls it. P1-T09's definer functions (notify(), the
-- default owner, mentions) ask it about ANOTHER person by setting request.jwt.claims locally, without
-- changing role. pg_temp.content_as does exactly that: it stays postgres (which bypasses RLS) and only
-- switches the claims. A check that read the record's table under RLS would answer true for everyone
-- here; the definer check answers per person.
-- =====================================================================================================
create function pg_temp.content_as(p uuid, t text, r uuid) returns boolean language plpgsql as $$
declare
  v boolean;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  v := private.can_read_record_content(t, r);
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
create function pg_temp.content_matrix(t text, r uuid) returns text language sql as $$
  select string_agg(u.who || ' ' || case when pg_temp.content_as(u.id, t, r) then '1' else '0' end, ' | ' order by u.n)
  from pg_temp.users u;
$$;
select is(current_user::text, 'postgres', 'H-2 (P1-T09 path): these checks run as postgres, with only the claims switched');
select is(pg_temp.content_matrix('daily_update', '24100000-0000-4000-8000-000000000010'),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 0 0 0 0'), 'can_read_record_content(daily_update): the author, their line, top; not HR');
select is(pg_temp.content_matrix('hr_request', '24300000-0000-4000-8000-000000000010'),
  pg_temp.want('1 1 0 0 0 0 0 0 0 1 1 0 0 0'), 'can_read_record_content(hr_request): the person and HR; not the Founder or the BH (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.content_matrix('joiner_setup', '24400000-0000-4000-8000-000000000001'),
  pg_temp.want('0 0 0 0 0 0 0 0 0 0 1 0 0 0'), 'can_read_record_content(joiner_setup): HR only; not the planned manager');
select is(pg_temp.content_matrix('work_sheet', '24500000-0000-4000-8000-000000000010'),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 1 0 0 0'), 'can_read_record_content(work_sheet): the person, their line, HR, top; not the Portal Admin');
select is(pg_temp.content_matrix('candidate', '24610000-0000-4000-8000-000000000001'),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 1 0 0'), 'can_read_record_content(candidate): top, HR, Talent; not the hiring TL');
select is(pg_temp.content_matrix('leave_request', '24a00000-0000-4000-8000-000000000010'),
  pg_temp.want('1 1 1 0 0 0 0 0 1 1 1 0 0 0'), 'can_read_record_content(leave_request): as its row (the person, their line, HR, top)');
select is(pg_temp.content_matrix('task', 'd0000000-0000-4000-8000-000000000001'),
  pg_temp.want('1 1 1 1 0 0 0 1 1 1 0 0 0 0'), 'can_read_record_content(task): task 1''s readers (nothing hidden) (Q-35: the Operations Head too)');
select is(pg_temp.content_matrix('performance_review', '24f00000-0000-4000-8000-000000000001'),
  pg_temp.want('1 1 1 0 0 0 0 0 1 0 1 0 0 0'), 'can_read_record_content(performance_review) PE1 draft: not yet the Employee');
select is(pg_temp.content_matrix('performance_review', '24f00000-0000-4000-8000-000000000003'),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 0 0'), 'can_read_record_content(performance_review) PH1, HR''s own draft: not HR (M-3)');
select is(pg_temp.content_matrix('handoff', '24d00000-0000-4000-8000-000000000001'),
  pg_temp.want('1 1 1 1 0 0 0 0 1 1 0 0 0 0'), 'can_read_record_content(handoff) HO1: top, OH, both departments, the requester''s line');
select is(pg_temp.content_matrix('access_request', '24900000-0000-4000-8000-000000000009'),
  pg_temp.want('1 1 1 0 0 0 0 0 1 0 0 0 0 1'), 'can_read_record_content(access_request) of the TL: the TL, top, the line, the Portal Admin');
select is(pg_temp.content_matrix('person', 'a0000000-0000-4000-8000-000000000010'),
  pg_temp.want('0 0 0 0 0 0 0 0 0 0 1 0 0 0'),
  'can_read_record_content(person) the Employee: people_private''s content readers, HR only (not self, the line or the Founder; coordinator''s decision on H-2)');
select is(pg_temp.content_matrix('alert', '24800000-0000-4000-8000-000000000001')
          || ' / ' || pg_temp.content_matrix('page', 'd0000000-0000-4000-8000-000000000001')
          || ' / ' || pg_temp.content_matrix('review', '24200000-0000-4000-8000-000000000001')
          || ' / ' || pg_temp.content_matrix('task', null),
  pg_temp.everyone('0') || ' / ' || pg_temp.everyone('0') || ' / ' || pg_temp.everyone('0') || ' / ' || pg_temp.everyone('0'),
  'can_read_record_content: alert (decision 9), unknown types (page, review) and a null id are refused for everyone');
select is(private.can_read_record_content('task', 'd0000000-0000-4000-8000-000000000001'), false,
  'can_read_record_content signed out (no claims), even as postgres: false');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ select private.can_read_record_content('task', 'd0000000-0000-4000-8000-000000000001') $q$),
  '42501', 'authenticated cannot call it directly (a private building block); policies use public.can_see_record');

-- Parity, row by row: for every record of every mapped table (seed and fixtures) and each of the 14
-- users, the definer answer must equal what the table's own RLS gives that user (the row), and, for a
-- table with hidden columns, its accessor (the content). Pass 1 records the RLS answers as each user
-- (keep_as); pass 2 asks can_read_record_content as postgres with the claims switched; pass 3 asks
-- public.can_see_record as each user. Round 3 (QA round 2, D-9): 'person' is mapped too, to the people
-- directory row and people_private's content readers (the coordinator's H-2 decision: records about a
-- person follow people_private, whose columns HR alone reads; private.people_private_hidden).
create temp table rmap (t text, tbl text) on commit drop;
insert into rmap values
  ('task', 'tasks'), ('project', 'projects'), ('milestone', 'milestones'), ('blocker', 'blockers'),
  ('handoff', 'handoffs'), ('meeting', 'meetings'), ('daily_update', 'daily_updates'),
  ('department_summary', 'department_summaries'), ('brand', 'brands'), ('client_issue', 'client_issues'),
  ('contract', 'contracts'), ('sow', 'sows'), ('sow_item', 'sow_items'), ('monthly_deliverable', 'monthly_deliverables'),
  ('onboarding_item', 'onboarding_items'), ('opportunity', 'opportunities'), ('call', 'calls'),
  ('growth_plan', 'growth_plans'), ('proposal', 'proposals'), ('invoice', 'invoices'), ('payment', 'payments'),
  ('ad_account', 'ad_accounts'), ('ad_campaign', 'ad_campaigns'), ('ad_creative', 'ad_creatives'),
  ('social_account', 'social_accounts'), ('content_item', 'content_items'), ('seo_site', 'seo_sites'),
  ('seo_issue', 'seo_issues'), ('creator', 'creators'), ('influencer_campaign', 'influencer_campaigns'),
  ('campaign_creator', 'campaign_creators'), ('studio_item', 'studio_items'), ('defect', 'defects'),
  ('release', 'releases'), ('incident', 'incidents'), ('evaluation', 'evaluations'), ('competitor', 'competitors'),
  ('recommendation', 'recommendations'), ('budget_plan', 'budget_plans'), ('client_report', 'client_reports'),
  ('decision', 'decisions'), ('performance_review', 'performance_reviews'), ('requisition', 'requisitions'),
  ('candidate', 'candidates'), ('leave_request', 'leave_requests'), ('hr_request', 'hr_requests'),
  ('joiner_setup', 'joiner_setups'), ('setup_request', 'setup_requests'), ('work_sheet', 'work_sheets'),
  ('access_request', 'access_requests'), ('integration_connection', 'integration_connections'),
  ('sync_run', 'sync_runs'), ('import', 'imports'), ('person', 'people');
create temp table recs (t text, tbl text, id uuid) on commit drop;
do $$
declare m record;
begin
  for m in select * from pg_temp.rmap loop
    execute format('insert into pg_temp.recs select %L, %L, id from public.%I', m.t, m.tbl, m.tbl);
  end loop;
end $$;
create temp table expect (u uuid, t text, id uuid, want boolean) on commit drop;
grant select on pg_temp.recs to authenticated;
grant select, insert on pg_temp.expect to authenticated;
-- Row under the caller's RLS; content through the table's accessor, if it has one (both as the caller).
-- A person's content is people_private's (its accessor is keyed by person_id).
create function pg_temp.row_visible(tbl text, r uuid) returns boolean language plpgsql as $$
declare v boolean;
begin
  execute format('select exists (select 1 from public.%I where id = $1)', tbl) into v using r;
  return v;
end $$;
create function pg_temp.content_visible(tbl text, r uuid) returns boolean language plpgsql as $$
declare v boolean := true;
begin
  -- P2-T11: the files and remarks on a joiner sheet stay HR's, though the Founder and the Business Head fill it.
  if tbl = 'joiner_setups' and public.is_top() then
    v := false;
  elsif tbl = 'people' then
    execute 'select exists (select 1 from private.people_private_hidden($1))' into v using r;
  elsif to_regprocedure(format('private.%I(uuid)', tbl || '_hidden')) is not null then
    execute format('select exists (select 1 from private.%I($1))', tbl || '_hidden') into v using r;
  end if;
  return v;
end $$;
-- Coverage, counted from the real data. Round 2 had 39 of the 53 mapped tables empty here (the seed
-- fills brands, opportunities and tasks; the fixtures above 11 more), so the parity held only 14 types
-- (QA round 2, D-9). Round 3 adds the D-9 rows above: every mapped type, and 'person', now has records,
-- and the list of empty types must stay empty.
select is(array(select r.t from pg_temp.rmap r
                where not exists (select 1 from pg_temp.recs c where c.t = r.t) order by r.t),
  '{}'::text[],
  'parity coverage: every one of the 53 mapped types and ''person'' has records here (round 2: 39 types empty)');
select is(array(select pg_temp.keep_as(u.id, $q$ insert into pg_temp.expect
                  select public.current_person_id(), r.t, r.id, pg_temp.row_visible(r.tbl, r.id) and pg_temp.content_visible(r.tbl, r.id)
                  from pg_temp.recs r $q$) from pg_temp.users u order by u.n),
  array(select (select count(*) from pg_temp.recs)::text from pg_temp.users u),
  'parity pass 1: each user''s RLS answer recorded for every record');
select is(array(select e.t || ' ' || e.id || ' ' || u.who || ' rls=' || e.want
                from pg_temp.expect e join pg_temp.users u on u.id = e.u
                where pg_temp.content_as(e.u, e.t, e.id) is distinct from e.want
                order by 1 limit 20),
  '{}'::text[], 'parity pass 2: can_read_record_content (postgres, claims switched) = the table''s RLS and accessor, every record of the 53 types and ''person'', 14 users');
-- (P1-T04p: the person is read once per statement, `(select ...)`, so each user checks only their own
-- expected rows; written `e.u = public.current_person_id()`, Postgres could call can_see_record on every
-- user's rows first, 14 times the work, about 115 s of this file. Same rows, same assertion.)
select is(pg_temp.matrix($q$ select 1 from pg_temp.expect e
                             where e.u = (select public.current_person_id()) and public.can_see_record(e.t, e.id) is distinct from e.want $q$),
  pg_temp.everyone('0'), 'parity pass 3: public.can_see_record as each user = the table''s RLS and accessor, every record of the 53 types and ''person''');

-- =====================================================================================================
-- M-1: a delegate never decides a request of whoever delegated approvals to them, on any request table.
-- The Founder and the Business Head, whose power never comes from a delegation, are not affected.
-- =====================================================================================================
-- The reviewer's R1 steps: the TL delegates approvals to tl2, who then approved the TL's own request.
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.access_requests set status = 'approved' where id = '24900000-0000-4000-8000-000000000009' $q$),
  '0', 'M-1 (R1): tl2, the TL''s delegate, cannot approve the TL''s own access request');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.access_requests set status = 'approved' where id = '24900000-0000-4000-8000-000000000010' $q$),
  '1', 'M-1 control: tl2 still decides for the TL''s team (the Employee) while the delegation runs');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
    $q$ update public.access_requests set status = 'approved' where id = '24900000-0000-4000-8000-000000000009' $q$),
  '0', 'M-1: the DMH, also the TL''s delegate, does not decide the TL''s access request during the delegation');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
    $q$ update public.leave_requests set status = 'approved' where id = '24a00000-0000-4000-8000-000000000009' $q$),
  '42501', 'M-1: nor the TL''s leave (a delegate never approves the delegator''s request)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000002',
    $q$ update public.leave_requests set status = 'approved' where id = '24a00000-0000-4000-8000-000000000009' $q$),
  '1', 'M-1 control: the Business Head approves the TL''s leave (Q-19: the manager, then the BH)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.hr_requests set status = 'resolved' where id = '24300000-0000-4000-8000-000000000010' $q$),
  '42501', 'M-1: HR, the Employee''s delegate, does not resolve the Employee''s HR request');
-- A Team Lead decides access for the people of their departments in base roles only. A peer Team Lead,
-- even with a grant on their department, goes to their own line (Q-19).
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.access_requests set status = 'approved' where id = '24900000-0000-4000-8000-000000000015' $q$),
  '0', 'M-1: the TL, granted performance ads, does not decide the access request of tl2, who leads it');

-- =====================================================================================================
-- M-2: work outcomes
-- =====================================================================================================
-- Tasks: the assignee never sets their own task approved, approved_at or first_pass (task 1: TL ->
-- Employee; task 9: DMH -> TL, reviewer DMH). Writers of task 1: BH, DMH, AM, TL, the assignee.
-- P1-T14 round 2 (security L-3, QA decision 1): a task is approved only from submitted or under review, so
-- task 1 is submitted first (as the owner; each matrix row is undone).
update public.tasks set status = 'submitted', deliverable_url = 'https://drive.example.test/r2-brief'
where id = 'd0000000-0000-4000-8000-000000000001';
select is(pg_temp.matrix($q$ update public.tasks set status = 'approved' where id = 'd0000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 1 0 0 0 1 1 42501 0 0 0 0'), 'M-2 (REST X6): task 1 approved by its writers, never by its assignee (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set first_pass = true where id = 'd0000000-0000-4000-8000-000000000001' $q$),
  '42501', 'M-2: the assignee cannot set first_pass');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.tasks set approved_at = now() where id = 'd0000000-0000-4000-8000-000000000001' $q$),
  '42501', 'M-2: the assignee cannot set approved_at');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.tasks set status = 'approved' where id = 'd0000000-0000-4000-8000-000000000009' $q$),
  '42501', 'M-2: the TL cannot approve task 9, assigned to them, although they lead its department');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
    $q$ update public.tasks set status = 'approved' where id = 'd0000000-0000-4000-8000-000000000009' $q$),
  '42501', 'M-2: the DMH (assigner and reviewer of task 9) holds the TL''s approvals delegation here (24b...002), so it is on the TL''s side of task 9 and does not approve it (P1-T04m round 2, M-1; 25_workflow_integrity has the DMH approving the TL''s task without one)');
-- Reviews: only on the record types with a review flow (task, content_item, studio_item, milestone,
-- campaign_creator, ad_creative), never by the subject of the work.
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ insert into public.reviews (record_type, record_id, reviewer_id, decision)
        values ('task', 'd0000000-0000-4000-8000-000000000009', public.current_person_id(), 'approved') $q$),
  '42501', 'M-2 (W1): the TL cannot review task 9, their own work');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
    $q$ insert into public.reviews (record_type, record_id, reviewer_id, decision)
        values ('task', 'd0000000-0000-4000-8000-000000000009', public.current_person_id(), 'approved') $q$),
  '42501', 'M-2: nor, holding the TL''s approvals delegation, does the DMH review task 9 (P1-T04m round 2, M-1; 25_workflow_integrity has the DMH reviewing without one)');
select is(pg_temp.matrix($q$ insert into public.reviews (record_type, record_id, reviewer_id, decision)
    values ('leave_request', '24a00000-0000-4000-8000-000000000010', public.current_person_id(), 'approved') $q$),
  pg_temp.everyone('42501'), 'M-2 (W1): nobody reviews a leave request (no review flow)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ insert into public.reviews (record_type, record_id, reviewer_id, decision)
        values ('daily_update', '24100000-0000-4000-8000-000000000010', public.current_person_id(), 'approved') $q$),
  '42501', 'M-2: nor a daily update');
-- Handoffs: accepted (or declined) only by the receiving side, never by the requester. HO1 goes to
-- performance ads: its receiving side is tl2 (who leads it), the DMH and the OH (over the Agency unit, Q-35) and the BH. The TL is the
-- requester (and holds a grant on performance ads here).
select is(pg_temp.matrix($q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id(), accepted_at = now()
                             where id = '24d00000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 42501 1 0 0 0 0 42501 0 0 0 0 0'),
  'M-2 (W1): HO1 accepted by the receiving side; not the requester (TL); not the DMH, who holds the TL''s delegation (P1-T04m R2-L2) (P2-T11: the Founder too) (Q-35: the Operations Head too)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000015',
    $q$ update public.handoffs set status = 'accepted', accepted_by = public.current_person_id(), accepted_at = now()
        where id = '24d00000-0000-4000-8000-000000000001' $q$),
  '42501', 'M-2: tl2 leads performance ads but holds the TL''s delegation, so it does not accept the TL''s HO1 (P1-T04m R2-L2; 25_workflow_integrity has tl2 accepting without one)');
select is(pg_temp.matrix(format($q$ insert into public.handoffs (from_department_id, to_department_id, requested_by, due_on, status)
    values (%L, %L, public.current_person_id(), '2027-01-09', 'accepted') $q$, pg_temp.dept('social_media'), pg_temp.dept('seo'))),
  pg_temp.everyone('42501'), 'M-2: nobody files a handoff already accepted');

-- =====================================================================================================
-- L-3: handoffs are filed and kept in the requester's own name, the Operations Head included.
-- =====================================================================================================
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000004',
    format($q$ insert into public.handoffs (from_department_id, to_department_id, requested_by, due_on)
               values (%L, %L, 'a0000000-0000-4000-8000-000000000010', '2027-01-09') $q$, pg_temp.dept('hr'), pg_temp.dept('finance'))),
  '42501', 'L-3 (F2): the OH cannot file a handoff in the Employee''s name');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000004',
    $q$ update public.handoffs set requested_by = 'a0000000-0000-4000-8000-000000000014' where id = '24d00000-0000-4000-8000-000000000001' $q$),
  '42501', 'L-3 (F2): the OH cannot re-point HO1''s requester');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000004',
    format($q$ update public.handoffs set to_department_id = %L where id = '24d00000-0000-4000-8000-000000000001' $q$, pg_temp.dept('finance'))),
  '1', 'L-3 control: the OH re-points HO1 to another department, the requester unchanged (Q-35)');

-- =====================================================================================================
-- M-3: performance reviews. Nobody inserts, edits or (before submit) reads a review of themselves; the
-- subject only acknowledges; after submission the score, comments and status belong to the reviewer.
-- =====================================================================================================
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.performance_reviews set score = 5.0, improvements = null where id = '24f00000-0000-4000-8000-000000000002' $q$),
  '42501', 'M-3 (W1): the Employee cannot change the score of their submitted review');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.performance_reviews set status = 'acknowledged', score = 5.0 where id = '24f00000-0000-4000-8000-000000000002' $q$),
  '42501', 'M-3: nor acknowledge and change the score at once');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010',
    $q$ update public.performance_reviews set status = 'acknowledged' where id = '24f00000-0000-4000-8000-000000000002' $q$),
  '1', 'M-3 control: the Employee acknowledges their submitted review');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ select 1 from public.performance_reviews where id = '24f00000-0000-4000-8000-000000000003' $q$),
  '0', 'M-3 (W1): HR does not read its own draft review (the employee rule: after submit)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set score = 5.0, status = 'acknowledged', reviewer_id = public.current_person_id()
        where id = '24f00000-0000-4000-8000-000000000003' $q$),
  '0', 'M-3 (W1): HR cannot rewrite its own review');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on, score, status)
        values (public.current_person_id(), '2025-Q2', 'a0000000-0000-4000-8000-000000000002', '2027-06-30', 5.0, 'draft') $q$),
  '42501', 'M-3 (W1): HR cannot create a review of itself');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on)
        values ('a0000000-0000-4000-8000-000000000010', '2025-Q2', 'a0000000-0000-4000-8000-000000000010', '2027-06-30') $q$),
  '42501', 'M-3: nobody is the reviewer of their own review');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ update public.performance_reviews set score = 4.0 where id = '24f00000-0000-4000-8000-000000000002' $q$),
  '42501', 'M-3: after submission HR does not change the score');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ update public.performance_reviews set score = 4.0 where id = '24f00000-0000-4000-8000-000000000002' $q$),
  '42501', 'M-3 (P4-T05): after submission the reviewer (TL) does not change the score either: a correction is a new version');
select is(pg_temp.matrix($q$ update public.performance_reviews set status = 'draft' where id = '24f00000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 0 42501 42501 42501 0 0 0'), 'M-3 (P4-T05): after submission nobody takes the review back to draft (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');

-- =====================================================================================================
-- The coordinator's round 2 decisions on the QA report (orchestration/reports/P1-T04-qa.md, round 1
-- FAIL) and on H-2. Fixtures for these cases are inserted here, after every case above, so they change
-- none of the counts above.
-- =====================================================================================================

-- ---- 'person': attachments on a person are personal documents ---------------------------------------
-- A record of type 'person' follows people_private's content readers (HR), not can_see_person (self,
-- line, HR, top). AT6 is a file attached to the Employee's person record.
insert into public.attachments (id, record_type, record_id, storage_path, name) values
  ('24700000-0000-4000-8000-000000000006', 'person', 'a0000000-0000-4000-8000-000000000010', 'r2/offer.pdf', 'ATT-offer-letter.pdf');
select is(pg_temp.matrix($q$ select 1 from public.attachments where id = '24700000-0000-4000-8000-000000000006' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 0 1 0 0 0'), 'person: a file on the Employee''s person record for HR only; not the Employee, the line or the Founder');
select is(pg_temp.matrix($q$ select 1 where public.can_see_record('person', 'a0000000-0000-4000-8000-000000000001') $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 0 1 0 0 0'), 'person: can_see_record(person, the Founder) for HR only, not the Founder ("flag only")');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ select 1 where public.can_see_record('person', '00000000-0000-4000-8000-000000000999') $q$),
  '0', 'person: HR gets false for an id that is no person');

-- ---- QA D-2: imports follow docs/04 §3 ---------------------------------------------------------------
-- Upload: the Portal Admin any sheet; Finance the billing sheets (invoices, payments); HR the people
-- sheets (people, people_private); nobody else, whatever the spec's filled-by says. Read: the Founder,
-- the Business Head, the Portal Admin and the uploader. IMF: Finance's invoices import.
-- Since P1-T18 round 2 an upload is made only through public.import_start (security L-1); the sheet rule
-- (private.import_may_load) is the same, and Finance also loads people_costs (26_security_r3); P1-T24
-- adds the two brand sheets for the Founder, the Business Head and the leads and heads.
insert into public.imports (id, sheet, file_name, created_by) values
  ('25100000-0000-4000-8000-000000000001', 'invoices', 'invoices.csv', 'a0000000-0000-4000-8000-000000000013');
select is(pg_temp.matrix($q$ select 1 from (select public.import_start('invoices', 'invoices.csv') r) x where r ->> 'ok' = 'true' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 1 1'),
  'D-2: invoices.csv: Finance ("import billing") and the Portal Admin; not the AM, TL, Sales Ops or HR (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ select 1 from (select public.import_start('payments', 'payments.csv') r) x where r ->> 'ok' = 'true' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 1 1'),
  'D-2: payments.csv: Finance and the Portal Admin (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ select 1 from (select public.import_start('people', 'people.csv') r) x where r ->> 'ok' = 'true' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 0 0 1'),
  'D-2: people.csv: HR ("import people") and the Portal Admin (P2-T11: the Founder and the Business Head too)');
-- P1-T24 (user decision 2026-12-24): the Founder, the Business Head and the leads and heads also upload
-- brands.csv (rows still written as the uploader: supabase/tests/imports/brand_uploads.test.sql).
select is(pg_temp.matrix($q$ select 1 from (select public.import_start('brands', 'brands.csv') r) x where r ->> 'ok' = 'true' $q$),
  pg_temp.want('1 1 1 1 1 0 0 1 1 0 0 0 0 1'),
  'D-2: brands.csv: the Portal Admin, and (P1-T24) the Founder, the Business Head, the DMH, the Operations Head, the Head of Sales, the AM and the Team Lead; not Finance, which fills two columns of it');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000013',
    $q$ update public.imports set sheet = 'brands' where id = '25100000-0000-4000-8000-000000000001' $q$),
  '42501', 'D-2: Finance cannot move its upload to a sheet it may not load');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000013',
    $q$ update public.imports set status = 'cancelled' where id = '25100000-0000-4000-8000-000000000001' $q$),
  '1', 'D-2 control: Finance cancels its own invoices upload');
select is(pg_temp.matrix($q$ select 1 from public.imports where id = '25100000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 1 1'), 'D-2: imports read by the Founder, the Business Head (§3 R), the Portal Admin and the uploader');

-- ---- QA D-3: filing a handoff is a write on Tasks and projects (docs/04 §3) ---------------------------
-- Each user files a handoff from their own home department to studio, in their own name. Writers: BH,
-- OH, AM, TL, Employee (within the department rules). Refused: the Founder (R), the Head of Sales (S),
-- the Sales executive and Sales Ops (O), HR, Talent, Finance. The DMH and the Portal Admin have no home
-- department, so the statement inserts no row (0).
select is(pg_temp.matrix(format($q$ insert into public.handoffs (from_department_id, to_department_id, requested_by, due_on)
    select p.department_id, %L, p.id, '2027-01-09' from public.people p
    where p.id = public.current_person_id() and p.department_id is not null $q$, pg_temp.dept('studio'))),
  pg_temp.want('1 1 0 1 42501 42501 42501 1 1 1 42501 42501 42501 0'),
  'D-3: handoffs filed by the Tasks-and-projects writers only (BH, OH, AM, TL, Employee) (P2-T11: the Founder too)');

-- ---- QA D-4: the Founder decides only as direct manager or as the Team Lead's manager (Q-19) ---------
-- tl3 (fictional) is a Team Lead of SEO who reports to the Founder; e3 (fictional) reports to tl3. LB is
-- the Business Head's leave (the BH reports to the Founder). The seed's Employee reports to the TL,
-- whose manager is the DMH, so the Founder only reads the Employee's requests.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status)
select x.id::uuid, x.email, x.name, x.role::public.app_role, d.unit_id, d.id, x.manager::uuid, 'active'
from public.departments d,
     (values ('a0000000-0000-4000-8000-000000000016', 'third.lead@kigantoglobal.test', 'Third Lead', 'team_lead', 'a0000000-0000-4000-8000-000000000001'),
             ('a0000000-0000-4000-8000-000000000017', 'third.report@kigantoglobal.test', 'Third Report', 'employee', 'a0000000-0000-4000-8000-000000000016')
     ) as x(id, email, name, role, manager)
where d.code = 'seo';
insert into public.leave_requests (id, person_id, from_date, to_date, kind, reason)
select ('25200000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       '2027-01-18', '2027-01-19', 'casual', 'LEAVE-D4-' || n
from unnest(array[2, 16, 17]) n;
insert into public.access_requests (id, person_id, scope_type, scope_id, reason) values
  ('25300000-0000-4000-8000-000000000017', 'a0000000-0000-4000-8000-000000000017', 'brand', 'b0000000-0000-4000-8000-000000000005', 'need it');
select is(pg_temp.matrix($q$ update public.leave_requests set status = 'approved' where id = '24a00000-0000-4000-8000-000000000010' $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 1 42501 42501 0 0 0'),
  'D-4: the Employee''s leave: the line below the Founder decides (TL, DMH, BH); the Founder does not (HR: M-1 delegation) (P2-T11: the Founder too)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000001',
    $q$ select 1 from public.leave_requests where id = '24a00000-0000-4000-8000-000000000010' $q$),
  '1', 'D-4 control: the Founder still reads the Employee''s leave');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000001',
    $q$ update public.access_requests set status = 'approved' where id = '24900000-0000-4000-8000-000000000010' $q$),
  '1', 'P2-T11 (D-4 before): the Founder decides the Employee''s access request too');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000001',
    $q$ update public.leave_requests set status = 'approved' where id = '25200000-0000-4000-8000-000000000002' $q$),
  '1', 'D-4: the Founder decides the Business Head''s leave (direct manager)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000001',
    $q$ update public.leave_requests set status = 'approved' where id = '25200000-0000-4000-8000-000000000016' $q$),
  '1', 'D-4: the Founder decides tl3''s leave (direct manager)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000001',
    $q$ update public.leave_requests set status = 'approved' where id = '25200000-0000-4000-8000-000000000017' $q$),
  '1', 'D-4: the Founder decides e3''s leave (Q-19 cover: the manager of e3''s Team Lead)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000001',
    $q$ update public.access_requests set status = 'approved' where id = '25300000-0000-4000-8000-000000000017' $q$),
  '1', 'D-4: the Founder decides e3''s access request (Q-19 cover)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000001',
    $q$ update public.leave_requests set status = 'cancelled' where id = '24a00000-0000-4000-8000-000000000009' $q$),
  '1', 'P2-T11 (D-4 before): and cancels the TL''s leave (the TL reports to the DMH)');

-- ---- QA D-5: a head reads the KPI targets of the department they lead (docs/04 §3) -------------------
-- KS: a target of the sales department, which the Head of Sales leads (seed). KF: one of finance, led
-- by Finance, which is no head role (§3 KPIs: Finance O), so led departments still give Finance nothing.
-- KMS: a measurement of the sales department.
insert into public.kpi_targets (id, kpi_code, scope_type, scope_id, period_type, target_value, effective_from) values
  ('25400000-0000-4000-8000-000000000001', 'FND-01', 'department', pg_temp.dept('sales'), 'month', 50, '2027-01-01'),
  ('25400000-0000-4000-8000-000000000002', 'FND-01', 'department', pg_temp.dept('finance'), 'month', 60, '2027-01-01');
insert into public.kpi_measurements (id, kpi_code, subject_type, subject_id, period_start, period_end, actual_value) values
  ('25410000-0000-4000-8000-000000000001', 'FND-01', 'department', pg_temp.dept('sales'), '2026-11-01', '2026-11-30', 7);
select is(pg_temp.matrix($q$ select 1 from public.kpi_targets where id = '25400000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 1 0 0 0 0 0 1 0 0 0'), 'D-5: the sales department''s target: top, HR, and the Head of Sales, who leads it');
select is(pg_temp.matrix($q$ select 1 from public.kpi_measurements where id = '25410000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 1 0 0 0 0 0 1 0 0 0'), 'D-5: the sales department''s measurement: the same');
select is(pg_temp.matrix($q$ select 1 from public.kpi_targets where id = '25400000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 0 0 0'), 'D-5 control: the finance department''s target: not Finance, which leads it but holds no head role');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000005',
    format($q$ insert into public.kpi_targets (kpi_code, scope_type, scope_id, period_type, target_value, effective_from)
               values ('FND-01', 'department', %L, 'month', 55, '2027-02-01') $q$, pg_temp.dept('sales'))),
  '42501', 'D-5 control: the Head of Sales reads the sales targets but does not set them (§3: S)');

-- ---- QA D-6: the Portal Admin changes the non-business alert rules only, enabled and thresholds ------
-- private.integration_alert_rules(): ad_account_disconnected, integration_stale, work_sheet_sync_failed.
select is(pg_temp.matrix($q$ update public.alert_rules set enabled = enabled where code = 'integration_stale' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 0 1'), 'D-6: integration_stale: the Founder, the Business Head and the Portal Admin');
select is(pg_temp.matrix($q$ update public.alert_rules set params = params where code = 'task_overdue' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 0 0 0 0'), 'D-6: task_overdue (a business rule): the Founder and the Business Head only');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000014', $q$ update public.alert_rules set enabled = false $q$),
  '3', 'D-6: the Portal Admin reaches exactly the three integration rules');
-- P1-T13 (P1-T04 security R2-L4): params keep exactly the keys a rule defines. integration_stale
-- defines none (spec/alert_rules.json), so the threshold change is shown on work_sheet_sync_failed
-- (runs), and the old value, an invented key, is refused.
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000014',
    $q$ update public.alert_rules set params = '{"runs": 5}'::jsonb where code = 'work_sheet_sync_failed' $q$),
  '1', 'D-6: the Portal Admin changes the threshold of an integration rule (work_sheet_sync_failed runs)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000014',
    $q$ update public.alert_rules set params = '{"hours": 6}'::jsonb where code = 'integration_stale' $q$),
  '22023', 'D-6 / R2-L4: but not a key the rule does not define (integration_stale has no thresholds)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000014',
    $q$ update public.alert_rules set severity = case when severity = 'low' then 'high'::public.severity else 'low'::public.severity end
        where code = 'integration_stale' $q$),
  '42501', 'D-6: but not its severity');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000014',
    $q$ update public.alert_rules set escalation = coalesce(escalation, '[]'::jsonb) || '[{"to": "founder"}]'::jsonb
        where code = 'integration_stale' $q$),
  '42501', 'D-6: nor its escalation');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000014',
    $q$ update public.alert_rules set manual_resolve = not coalesce(manual_resolve, false), enabled = false
        where code = 'work_sheet_sync_failed' $q$),
  '42501', 'D-6: nor manual_resolve, even together with enabled');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000002',
    $q$ update public.alert_rules set severity = case when severity = 'low' then 'high'::public.severity else 'low'::public.severity end
        where code = 'integration_stale' $q$),
  '1', 'D-6 control: the Business Head changes any column of any rule');

-- ---- M-3, found by the mutation check (R10) -----------------------------------------------------------
-- "Nobody is the reviewer of their own review" holds on update too, not only on insert (#79). HR prepares
-- the Employee's draft PE1 (reviewer: the TL) and may edit it, but not name the Employee as its reviewer;
-- the TL, its reviewer, may not hand it to the Employee either. The other users do not reach the draft
-- (0). This is the one part of HR's write rule that neither the select rule (HR's own draft is hidden
-- from HR) nor guard_performance_reviews (the subject only acknowledges) also covers.
select is(pg_temp.matrix($q$ update public.performance_reviews set reviewer_id = person_id
                             where id = '24f00000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 0 42501 0 42501 0 0 0'),
  'M-3: nobody makes the subject the reviewer of their own review on update (HR and the TL refused) (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');

select * from finish();
rollback;

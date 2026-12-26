-- P1-T04b round 3: column write guards, part 3 (supabase/migrations/20261223120000_05c_column_guards.sql and
-- 20261223160000_05d_audit_policy.sql). Same harness as 27 and 28: each rule with its legitimate flow beside it,
-- as the 14 seeded users where the row is theirs to write (pg_temp.matrix).
--   1  tasks: every insert draft or assigned (QA O-4, security L-3, P1-T14 H-1/M-1); the work-step times
--      are the database's (QA D-2); key, source, source_ref (P1-T14 M-3, QA O-1)
--   2  proposals: status approved only through approve_proposal; sent needs approval; re-pricing clears it
--      (QA D-1, security M-1, QA O-5)
--   3  contracts: re-pricing clears approved_by; active needs it; gst_rate and payment terms Finance's
--      (security L-1, QA O-3)
--   4  decisions: filed open; decider is the top; decided_at stamped (security L-2, QA O-1, O-2)
--   5  daily updates: work_date fixed once submitted, never submitted ahead (security L-4)
--   6  people: role_changed_at stamped, the system columns, employment_status, set_person_role
--      (security L-5, I-4, QA O-1)
--   7  the other system columns (QA O-1): brands, candidates, content_items (and security I-3),
--      setup_requests
--   8  the "Left" list delivered (QA D-4): invoices and payments, monthly_deliverables, role_profiles,
--      synced rows
--   9  05d (security I-1, I-2)
-- Fixtures are fictional, inserted as postgres in this rolled-back transaction.
begin;
select plan(59);

-- ---- sign-in (the harness of 27_column_guards) ----------------------------------------------------------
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

create temp table kept (k text primary key, v text) on commit drop;

create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(u.id, q), ' | ' order by u.n) from pg_temp.users u;
$$;

create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;

create function pg_temp.dept(code text) returns uuid language sql as $$
  select id from public.departments where departments.code = dept.code;
$$;

-- =====================================================================================================
-- 1. Tasks
-- =====================================================================================================
-- K1 the Employee's, assigned by the TL (its reviewer), status assigned, no work-step time yet.
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at, status)
select '29e10000-0000-4000-8000-000000000001', 'W29-K1', 'Employee task', d.id, d.unit_id,
       'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009',
       now() + interval '3 days', 'assigned'
from public.departments d where d.code = 'social_media';

create function pg_temp.ins(who uuid, st text) returns text language sql as $$
  select pg_temp.run_as(who, format($q$ insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at, status)
     select 'W29-INS', 'Filed for the Employee', d.id, d.unit_id, public.current_person_id(), 'a0000000-0000-4000-8000-000000000010',
            now() + interval '2 days', %L from public.departments d where d.code = 'social_media' $q$, st));
$$;
select is((select string_agg(s || '=' || pg_temp.ins('a0000000-0000-4000-8000-000000000009', s), ' ' order by o)
           from unnest(enum_range(null::public.task_status)::text[]) with ordinality x(s, o)),
  'draft=1 assigned=1 acknowledged=42501 in_progress=42501 blocked=42501 submitted=42501 under_review=42501 changes_requested=42501 approved=42501 closed=42501 cancelled=42501',
  'O-4, L-3: the TL files the Employee''s task only as draft or assigned (no task is filed approved, closed or submitted)');
select is((select string_agg(s || '=' || pg_temp.ins('a0000000-0000-4000-8000-000000000002', s), ' ' order by o)
           from unnest(array['assigned', 'submitted', 'approved', 'closed']) with ordinality x(s, o)),
  'assigned=1 submitted=42501 approved=42501 closed=42501',
  'O-4: nor does the Business Head (P1-T14 H-1: no task starts submitted, so none is handed on and self-approved)');
insert into kept select 'TINS', pg_temp.keep_as('a0000000-0000-4000-8000-000000000009',
  $q$ insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at, status,
                                acknowledged_at, started_at, submitted_at, reviewed_at, approved_at, closed_at, first_pass)
     select 'W29-TIMES', 'Filed with times', d.id, d.unit_id, public.current_person_id(), 'a0000000-0000-4000-8000-000000000010',
            now() + interval '2 days', 'assigned', '2020-01-01', '2020-01-01', '2020-01-01', '2020-01-01', '2020-01-01', '2020-01-01', true
     from public.departments d where d.code = 'social_media' $q$);
select is((select v from kept where k = 'TINS') || ' ' ||
          (select concat_ws(',', acknowledged_at, started_at, submitted_at, reviewed_at, approved_at, closed_at, first_pass) from public.tasks where title = 'Filed with times'),  -- by title: P1-T14 round 2 replaces a sent key
  '1 ', 'P1-T14 M-1: a task filed with work-step, review and approval times keeps none of them (all null)');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000009', $q$ insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at, source)
     select 'W29-SRC', 'x', d.id, d.unit_id, public.current_person_id(), 'a0000000-0000-4000-8000-000000000010', now() + interval '2 days', 'alert'
     from public.departments d where d.code = 'social_media' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000009', $q$ insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at, source_ref)
     select 'W29-SRC', 'x', d.id, d.unit_id, public.current_person_id(), 'a0000000-0000-4000-8000-000000000010', now() + interval '2 days', gen_random_uuid()
     from public.departments d where d.code = 'social_media' $q$),
  '42501 42501', 'O-1: source and source_ref are the system''s on insert');
select is(pg_temp.matrix($q$ update public.tasks set submitted_at = '2020-01-01' where id = '29e10000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 42501 42501 0 0 0 0 0 42501 42501 0 0 0 0'),
  'D-2: nobody types submitted_at (K1''s writers: BH, DMH, TL, the assignee)');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set status = 'acknowledged', acknowledged_at = '2020-01-01' where id = '29e10000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.tasks set started_at = now() where id = '29e10000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000009', $q$ update public.tasks set acknowledged_at = now() where id = '29e10000-0000-4000-8000-000000000001' $q$),
  '42501 42501 42501', 'D-2: not with the move either, and not acknowledged_at or started_at (the assignee and the TL)');
insert into kept select 'MV1', pg_temp.keep_as('a0000000-0000-4000-8000-000000000010',
  $q$ update public.tasks set status = 'acknowledged' where id = '29e10000-0000-4000-8000-000000000001' $q$);
insert into kept select 'MV2', pg_temp.keep_as('a0000000-0000-4000-8000-000000000010',
  $q$ update public.tasks set status = 'in_progress' where id = '29e10000-0000-4000-8000-000000000001' $q$);
insert into kept select 'MV3', pg_temp.keep_as('a0000000-0000-4000-8000-000000000010',
  $q$ update public.tasks set status = 'submitted' where id = '29e10000-0000-4000-8000-000000000001' $q$);
select is((select string_agg(v, ' ' order by k) from kept where k like 'MV_') || ' ' ||
          (select concat_ws(' ', (acknowledged_at = now())::text, (started_at = now())::text, (submitted_at = now())::text) from public.tasks where id = '29e10000-0000-4000-8000-000000000001'),
  '1 1 1 true true true', 'D-2 control: the assignee''s moves write acknowledged_at, started_at and submitted_at (the database''s time)');
select is(pg_temp.matrix($q$ update public.tasks set key = 'W29-K1X' where id = '29e10000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 42501 42501 0 0 0 0 0 42501 42501 0 0 0 0'),
  'P1-T14 M-3: nobody re-keys a task (links, alerts and threads open it by key)');
select is(pg_temp.matrix($q$ update public.tasks set source = 'alert' where id = '29e10000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 42501 42501 0 0 0 0 0 42501 42501 0 0 0 0'),
  'O-1: nor changes where it came from');

-- =====================================================================================================
-- 2. Proposals
-- =====================================================================================================
-- P1 on OPP-0006 in review, prepared by the TL; filed as postgres.
insert into public.proposals (id, opportunity_id, version, status, prepared_by, value, monthly_value, term_months) values
  ('29e20000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006', 1, 'in_review',
   'a0000000-0000-4000-8000-000000000009', 18000000, 1500000, 12);
select is(pg_temp.matrix($q$ update public.proposals set status = 'approved' where id = '29e20000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 42501 0 0 42501 42501 42501 42501 0 0 0 0 0 0'),
  'D-1, M-1: no writer sets status approved by hand (only approve_proposal)');
select is(pg_temp.matrix($q$ update public.proposals set status = 'sent', sent_at = now() where id = '29e20000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 42501 0 0 42501 42501 42501 42501 0 0 0 0 0 0'),
  'M-1: nor sends a proposal that is not approved (docs/02: internal approval before sending)');
select is((select string_agg(s || '=' || pg_temp.run_as('a0000000-0000-4000-8000-000000000008',
             format($q$ insert into public.proposals (opportunity_id, version, status) values ('c0000000-0000-4000-8000-000000000006', 7, %L) $q$, s)), ' ' order by o)
           from unnest(enum_range(null::public.proposal_status)::text[]) with ordinality x(s, o)),
  'drafting=1 in_review=1 approved=42501 sent=42501 revised=1 accepted=42501 rejected=1 expired=1',
  'D-1: the AM files a proposal before approval only (never approved, sent or accepted)');
insert into kept select 'AP', pg_temp.keep_as('a0000000-0000-4000-8000-000000000005', $q$ select public.approve_proposal('29e20000-0000-4000-8000-000000000001') $q$);
select is((select v from kept where k = 'AP') || ' ' ||
          (select concat_ws(' ', status, (approved_at = now())::text, approver_id) from public.proposals where id = '29e20000-0000-4000-8000-000000000001'),
  '1 approved true a0000000-0000-4000-8000-000000000005', 'O-5: approve_proposal records the approver (the Head of Sales)');
select is(pg_temp.matrix($q$ update public.proposals set status = 'sent', sent_at = now() where id = '29e20000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 1 0 0 1 1 1 1 0 0 0 0 0 0'), 'M-1 control: once approved, the proposal''s writers send it');
insert into kept select 'RP', pg_temp.keep_as('a0000000-0000-4000-8000-000000000008',
  $q$ update public.proposals set monthly_value = 1200000 where id = '29e20000-0000-4000-8000-000000000001' $q$);
select is((select v from kept where k = 'RP') || ' ' ||
          (select concat_ws(' ', status, coalesce(approved_at::text, 'null'), coalesce(approver_id::text, 'null'), monthly_value) from public.proposals where id = '29e20000-0000-4000-8000-000000000001'),
  '1 revised null null 1200000', 'M-1: the AM re-prices the approved proposal: the approval is cleared and the proposal is revised');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000008', $q$ update public.proposals set status = 'sent' where id = '29e20000-0000-4000-8000-000000000001' $q$),
  '42501', 'M-1: so the re-priced proposal is not sent until approved again');
update public.proposals set status = 'approved', approved_at = now() - interval '1 day', approver_id = 'a0000000-0000-4000-8000-000000000005'
where id = '29e20000-0000-4000-8000-000000000001';
insert into kept select 'BK', pg_temp.keep_as('a0000000-0000-4000-8000-000000000006',
  $q$ update public.proposals set status = 'drafting' where id = '29e20000-0000-4000-8000-000000000001' $q$);
select is((select v from kept where k = 'BK') || ' ' ||
          (select concat_ws(' ', status, coalesce(approved_at::text, 'null'), coalesce(approver_id::text, 'null')) from public.proposals where id = '29e20000-0000-4000-8000-000000000001'),
  '1 drafting null null', 'D-1: moving an approved proposal back to drafting clears its approval');

-- =====================================================================================================
-- 3. Contracts
-- =====================================================================================================
-- C1 on b1, draft; written as postgres (approved below as postgres too, standing in for approve_contract).
insert into public.contracts (id, brand_id, pricing_model, status, start_on, monthly_fee) values
  ('29e30000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'retainer', 'draft', current_date, 5000000);
select is(
  (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'contracts' and column_name = 'gst_rate')
  || ' ' || (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'contracts' and column_name = 'payment_terms_days'),
  '18 7', 'O-3: the defaults guard_contracts holds other roles to (spec def:18, def:7)');
select is(pg_temp.matrix($q$ update public.contracts set status = 'active' where id = '29e30000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 42501 0 0 42501 0 0 0 0 0 0 0 42501 0'), 'L-1: an unapproved contract does not go active (Finance: not its column either)');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000005', $q$ insert into public.contracts (brand_id, pricing_model, start_on, status) values ('b0000000-0000-4000-8000-000000000001', 'retainer', current_date, 'active') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000005', $q$ insert into public.contracts (brand_id, pricing_model, start_on, gst_rate) values ('b0000000-0000-4000-8000-000000000001', 'retainer', current_date, 5) $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000005', $q$ insert into public.contracts (brand_id, pricing_model, start_on, payment_terms_days) values ('b0000000-0000-4000-8000-000000000001', 'retainer', current_date, 60) $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000005', $q$ insert into public.contracts (brand_id, pricing_model, start_on) values ('b0000000-0000-4000-8000-000000000001', 'retainer', current_date) $q$),
  '42501 42501 42501 1', 'L-1, O-3: the Head of Sales files a draft at the default GST rate and terms; never active, never other terms');
select is(pg_temp.matrix($q$ update public.contracts set payment_terms_days = 30 where id = '29e30000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 42501 0 0 42501 0 0 0 0 0 0 0 1 0'), 'O-3: payment terms are Finance''s (spec @finance)');
update public.contracts set approved_by = 'a0000000-0000-4000-8000-000000000001' where id = '29e30000-0000-4000-8000-000000000001';
select is(pg_temp.matrix($q$ update public.contracts set status = 'active' where id = '29e30000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 1 0 0 1 0 0 0 0 0 0 0 42501 0'), 'L-1 control: the approved contract goes active (the status is not Finance''s)');
insert into kept select 'CP', pg_temp.keep_as('a0000000-0000-4000-8000-000000000005',
  $q$ update public.contracts set monthly_fee = 4000000 where id = '29e30000-0000-4000-8000-000000000001' $q$);
select is((select v from kept where k = 'CP') || ' ' ||
          (select concat_ws(' ', status, coalesce(approved_by::text, 'null'), monthly_fee) from public.contracts where id = '29e30000-0000-4000-8000-000000000001'),
  '1 draft null 4000000', 'L-1: the draft contract re-priced: approved_by is cleared');
update public.contracts set approved_by = 'a0000000-0000-4000-8000-000000000001', status = 'active' where id = '29e30000-0000-4000-8000-000000000001';
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000005', $q$ update public.contracts set one_time_fee = 100000 where id = '29e30000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000005', $q$ update public.contracts set signed_deed_url = 'https://example.test/deed' where id = '29e30000-0000-4000-8000-000000000001' $q$),
  '42501 1', 'L-1: an active contract is not re-priced without a new approval; its other fields change');

-- =====================================================================================================
-- 4. Decisions
-- =====================================================================================================
select is(pg_temp.matrix($q$ insert into public.decisions (title, owner_id, decider_id, required_by, status)
                             values ('x', public.current_person_id(), 'a0000000-0000-4000-8000-000000000001', current_date + 5, 'decided') $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'),
  'L-2, O-2: only the Founder or the BH files a decision already decided');
select is(pg_temp.matrix($q$ insert into public.decisions (title, owner_id, decider_id, required_by, status)
                             values ('x', public.current_person_id(), 'a0000000-0000-4000-8000-000000000001', current_date + 5, 'cancelled') $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'),
  'L-2: or cancelled');
select is(pg_temp.matrix($q$ insert into public.decisions (title, owner_id, decider_id, required_by)
                             values ('x', public.current_person_id(), 'a0000000-0000-4000-8000-000000000001', current_date + 5) $q$),
  pg_temp.want('1 1 1 1 1 42501 42501 1 1 42501 42501 42501 42501 42501'),
  'L-2 control: the raisers (DMH, OH, Head of Sales, AM, TL) file an open decision for the Founder');
select is(pg_temp.matrix($q$ insert into public.decisions (title, owner_id, decider_id, required_by)
                             values ('x', public.current_person_id(), 'a0000000-0000-4000-8000-000000000003', current_date + 5) $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'),
  'L-2: the decider is the Founder or the Business Head (the DMH named: refused for everyone, the DMH itself included)');
insert into public.decisions (id, title, owner_id, decider_id, required_by, brand_id) values
  ('29e40000-0000-4000-8000-000000000001', 'Pause b1 Google ads?', 'a0000000-0000-4000-8000-000000000008',
   'a0000000-0000-4000-8000-000000000001', current_date + 5, 'b0000000-0000-4000-8000-000000000001');
select is(pg_temp.matrix($q$ update public.decisions set decider_id = 'a0000000-0000-4000-8000-000000000009' where id = '29e40000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 42501 0 0 0 0 0 0'), 'L-2: nor re-pointed at someone else afterwards');
select is(pg_temp.matrix($q$ update public.decisions set status = 'decided', decision = 'Pause', decided_at = '2020-01-01' where id = '29e40000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 42501 0 0 0 0 0 0'), 'O-1: decided_at is never typed, the deciders included');
insert into kept select 'DEC', pg_temp.keep_as('a0000000-0000-4000-8000-000000000002',
  $q$ update public.decisions set status = 'decided', decision = 'Pause' where id = '29e40000-0000-4000-8000-000000000001' $q$);
select is((select v from kept where k = 'DEC') || ' ' || (select (decided_at = now())::text from public.decisions where id = '29e40000-0000-4000-8000-000000000001'),
  '1 true', 'O-1: the BH decides; decided_at is the database''s time');

-- =====================================================================================================
-- 5. Daily updates
-- =====================================================================================================
insert into public.daily_updates (id, person_id, work_date, completed, submitted_at, is_late) values
  ('29e50000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', current_date - 1, 'Posted', now() - interval '1 day', false);
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.daily_updates set work_date = current_date - 4 where id = '29e50000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.daily_updates set completed = 'Posted two reels' where id = '29e50000-0000-4000-8000-000000000001' $q$),
  '42501 1', 'L-4: a submitted update keeps its day (no move onto a missed day); its text still changes');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ insert into public.daily_updates (person_id, work_date, completed, submitted_at)
     values (public.current_person_id(), (now() at time zone 'Asia/Kolkata')::date + 5, 'x', now()) $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ insert into public.daily_updates (person_id, work_date, completed)
     values (public.current_person_id(), (now() at time zone 'Asia/Kolkata')::date + 5, 'draft') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ insert into public.daily_updates (person_id, work_date, completed, submitted_at)
     values (public.current_person_id(), (now() at time zone 'Asia/Kolkata')::date, 'x', now()) $q$),
  '42501 1 1', 'L-4: no update is submitted for a future IST day (a draft may be started); today''s is');
insert into public.daily_updates (id, person_id, work_date, completed) values
  ('29e50000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000010', (now() at time zone 'Asia/Kolkata')::date + 3, 'draft');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ update public.daily_updates set submitted_at = now() where id = '29e50000-0000-4000-8000-000000000002' $q$),
  '42501', 'L-4: nor is a future draft submitted ahead (U1)');

-- =====================================================================================================
-- 6. People
-- =====================================================================================================
insert into kept select 'RC', pg_temp.keep_as('a0000000-0000-4000-8000-000000000011',
  $q$ update public.people set role = 'talent' where id = 'a0000000-0000-4000-8000-000000000010' $q$);
select is((select v from kept where k = 'RC') || ' ' || (select (role_changed_at = now())::text from public.people where id = 'a0000000-0000-4000-8000-000000000010'),
  '1 true', 'L-5: HR''s role change is stamped in role_changed_at');
update public.people set role = 'employee' where id = 'a0000000-0000-4000-8000-000000000010';
select is(pg_temp.matrix($q$ update public.people set role_changed_at = '2020-01-01' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 42501 42501 42501 0 0 0'), 'L-5: nobody types role_changed_at (HR, the TL, the person)');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000011', $q$ update public.people set first_sign_in_at = now() where id = 'a0000000-0000-4000-8000-000000000010' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011', $q$ update public.people set welcome_sent_at = now() where id = 'a0000000-0000-4000-8000-000000000010' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011', $q$ update public.people set setup_completed_at = now() where id = 'a0000000-0000-4000-8000-000000000010' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.people (work_email, full_name, role, employment_status, manager_id, unit_id, department_id, first_sign_in_at)
        select 'r3.joiner@kigantoglobal.test', 'Round Three', 'employee', 'onboarding', 'a0000000-0000-4000-8000-000000000009', d.unit_id, d.id, now()
        from public.departments d where d.code = 'social_media' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
    $q$ insert into public.people (work_email, full_name, role, employment_status, manager_id, unit_id, department_id)
        select 'r3.joiner@kigantoglobal.test', 'Round Three', 'employee', 'onboarding', 'a0000000-0000-4000-8000-000000000009', d.unit_id, d.id
        from public.departments d where d.code = 'social_media' $q$),
  '42501 42501 42501 42501 1', 'O-1: HR never types first_sign_in_at (joiner_not_signed_in), welcome_sent_at or setup_completed_at; a plain joiner passes');
-- I-4: employment_status alone re-checks the manager rule. J1: an onboarding person without a manager.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, employment_status)
select '29e60000-0000-4000-8000-000000000001', 'r3.nomanager@kigantoglobal.test', 'No Manager Yet', 'employee', d.unit_id, d.id, 'onboarding'
from public.departments d where d.code = 'social_media';
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000011', $q$ update public.people set employment_status = 'active' where id = '29e60000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011', $q$ update public.people set employment_status = 'active', manager_id = 'a0000000-0000-4000-8000-000000000009' where id = '29e60000-0000-4000-8000-000000000001' $q$),
  '42501 1', 'I-4: activating a person with no manager is refused (the trigger now fires on employment_status); with one it passes');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000001', $q$ select public.set_person_role('a0000000-0000-4000-8000-000000000009', 'employee') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000001', $q$ select public.set_person_role('a0000000-0000-4000-8000-000000000003', 'team_lead') $q$),
  '42501 42501', 'I-4: set_person_role keeps a department''s Team Lead and a unit''s head in post until the post is handed on');
update public.people set employment_status = 'active' where id = '29e60000-0000-4000-8000-000000000001';
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000001', $q$ select public.set_person_role('29e60000-0000-4000-8000-000000000001', 'sales_exec') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000001', $q$ select public.set_person_role('29e60000-0000-4000-8000-000000000001', 'business_head') $q$),
  '42501 1', 'I-4: set_person_role re-checks the manager rule (an active person below the top needs one); the top needs none');
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000002' where code = 'social_media';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000001', $q$ select public.set_person_role('a0000000-0000-4000-8000-000000000009', 'employee') $q$),
  '1', 'I-4 control: once the department is handed on, the Founder changes the former lead''s role');

-- =====================================================================================================
-- 7. The other system columns (QA O-1) and the content insert rules (security I-3)
-- =====================================================================================================
select is(pg_temp.matrix($q$ update public.brands set next_review_on = current_date + 30 where id = 'b0000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 42501 0 0 42501 0 0 0 0 42501 0'), 'O-1: next_review_on is computed (spec @sys), for every writer');
insert into kept select 'BH1', pg_temp.keep_as('a0000000-0000-4000-8000-000000000008',
  $q$ update public.brands set health = 'amber', health_reason = 'Late approvals (fictional)' where id = 'b0000000-0000-4000-8000-000000000001' $q$);
select is((select v from kept where k = 'BH1') || ' ' || (select (health_updated_at = now())::text from public.brands where id = 'b0000000-0000-4000-8000-000000000001'),
  '1 true', 'O-1: the AM''s health call stamps health_updated_at');
insert into public.requisitions (id, department_id, role_title, requested_by) values
  ('29e70000-0000-4000-8000-000000000001', pg_temp.dept('social_media'), 'Content writer', 'a0000000-0000-4000-8000-000000000009');
insert into public.candidates (id, requisition_id, name, email) values
  ('29e70000-0000-4000-8000-000000000002', '29e70000-0000-4000-8000-000000000001', 'Candidate R3', 'cand.r3@kigantoglobal.test');
select is(pg_temp.matrix($q$ update public.candidates set stage_at = '2020-01-01' where id = '29e70000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('0 42501 0 0 0 0 0 0 42501 0 42501 42501 0 0'), 'O-1: nobody types candidates.stage_at');
insert into kept select 'ST', pg_temp.keep_as('a0000000-0000-4000-8000-000000000012',
  $q$ update public.candidates set stage = 'screened' where id = '29e70000-0000-4000-8000-000000000002' $q$);
select is((select v from kept where k = 'ST') || ' ' || (select (stage_at = now())::text from public.candidates where id = '29e70000-0000-4000-8000-000000000002'),
  '1 true', 'O-1: Talent''s stage move stamps stage_at');
insert into public.social_accounts (id, brand_id, platform, handle) values
  ('29e70000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001', 'instagram', 't04b_r3_demo_foods');
insert into public.content_items (id, brand_id, social_account_id, format, title, planned_publish_at, owner_id) values
  ('29e70000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001', '29e70000-0000-4000-8000-000000000003',
   'reel', 'Soup of the week', now() + interval '2 days', 'a0000000-0000-4000-8000-000000000010');
select is(pg_temp.matrix($q$ update public.content_items set qc_passed_at = now() where id = '29e70000-0000-4000-8000-000000000004' $q$),
  pg_temp.want('0 0 42501 0 0 0 0 42501 42501 42501 0 0 0 0'), 'O-1: nobody types qc_passed_at (the TL included)');
-- P3-T05: at internal review, with every point of the checklist in use answered.
update public.content_items set status = 'internal_review', caption = 'Soup' where id = '29e70000-0000-4000-8000-000000000004';
insert into kept select 'QC', pg_temp.keep_as('a0000000-0000-4000-8000-000000000009',
  $q$ update public.content_items set qc_passed_by = public.current_person_id(),
        qc_checklist = (select jsonb_build_object('template_id', t.id, 'version', 2, 'answers', (select jsonb_object_agg(i ->> 'code', 'yes') from jsonb_array_elements(t.items) i))
                        from public.qc_templates t where t.applies_to = 'content_item' and t.active)
      where id = '29e70000-0000-4000-8000-000000000004' $q$);
select is((select v from kept where k = 'QC') || ' ' || (select (qc_passed_at = now())::text from public.content_items where id = '29e70000-0000-4000-8000-000000000004'),
  '1 true', 'O-1: the TL passes QC and qc_passed_at is stamped');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ insert into public.content_items (brand_id, social_account_id, format, title, planned_publish_at, owner_id)
     values ('b0000000-0000-4000-8000-000000000001', '29e70000-0000-4000-8000-000000000003', 'story', 'x', now(), 'a0000000-0000-4000-8000-000000000017') $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ insert into public.content_items (brand_id, social_account_id, format, title, planned_publish_at, owner_id, designer_id)
     values ('b0000000-0000-4000-8000-000000000001', '29e70000-0000-4000-8000-000000000003', 'story', 'x', now(), public.current_person_id(), public.current_person_id()) $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ insert into public.content_items (brand_id, social_account_id, format, title, planned_publish_at, owner_id, publish_correct)
     values ('b0000000-0000-4000-8000-000000000001', '29e70000-0000-4000-8000-000000000003', 'story', 'x', now(), public.current_person_id(), false) $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ insert into public.content_items (brand_id, social_account_id, format, title, planned_publish_at, owner_id)
     values ('b0000000-0000-4000-8000-000000000001', '29e70000-0000-4000-8000-000000000003', 'story', 'x', now(), public.current_person_id()) $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000009', $q$ insert into public.content_items (brand_id, social_account_id, format, title, planned_publish_at, owner_id, designer_id)
     values ('b0000000-0000-4000-8000-000000000001', '29e70000-0000-4000-8000-000000000003', 'story', 'x', now(), 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000010') $q$),
  '42501 42501 42501 1 1', 'I-3: the Employee files content as its own owner, without a designer or publish_correct false; the TL assigns them');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000011', $q$ insert into public.setup_requests (person_id, kind, scope_id, approver_id, joiner_setup_id)
     values ('a0000000-0000-4000-8000-000000000010', 'brand_member', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000008', gen_random_uuid()) $q$),
  '42501', 'O-1: HR does not type setup_requests.joiner_setup_id (the setup panel''s Create writes it)');

-- =====================================================================================================
-- 8. The "Left" list (QA D-4)
-- =====================================================================================================
-- Invoices and payments: INV1 on b1 (AM a08).
insert into public.invoices (id, brand_id, kind, period_month, issued_on, due_on, amount, gst, total, status) values
  ('29e80000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'tax_invoice', '2026-11-01',
   '2026-11-01', '2026-11-08', 15000000, 2700000, 17700000, 'not_sent');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000008', $q$ update public.invoices set status = 'sent', sent_on = current_date where id = '29e80000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000008', $q$ update public.invoices set amount = 1 where id = '29e80000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000008', $q$ update public.invoices set paid_on = current_date where id = '29e80000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ update public.invoices set amount = 1, total = 2700001, paid_on = current_date where id = '29e80000-0000-4000-8000-000000000001' $q$),
  '1 42501 42501 1', 'D-4: the AM marks the invoice sent, never its amount or paid date (Finance''s)');
-- P2-T06: recorded after the case above, as a payment settles the invoice and the AM cannot undo that.
insert into public.payments (id, invoice_id, amount, received_on, method, reference) values
  ('29e80000-0000-4000-8000-000000000002', '29e80000-0000-4000-8000-000000000001', 17700000, '2026-11-07', 'bank_transfer', 'R3-REF-1');
select is(
  pg_temp.run_as('a0000000-0000-4000-8000-000000000008', $q$ update public.payments set reference = 'x' where id = '29e80000-0000-4000-8000-000000000002' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000008', $q$ insert into public.payments (invoice_id, amount, received_on) values ('29e80000-0000-4000-8000-000000000001', 1, current_date) $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ update public.payments set reference = 'x' where id = '29e80000-0000-4000-8000-000000000002' $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000013', $q$ insert into public.payments (invoice_id, amount, received_on) values ('29e80000-0000-4000-8000-000000000001', 1, current_date) $q$),
  '42501 42501 1 1', 'D-4: payments are Finance''s (spec @finance): the AM neither records nor edits one');
-- monthly_deliverables: a social media line of a b1 SOW (AM a08; the line's TL a09).
insert into public.sows (id, brand_id, version, status) values ('29e80000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001', 1, 'signed');
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, owner_department_id)
select '29e80000-0000-4000-8000-000000000004', '29e80000-0000-4000-8000-000000000003', s.id, 'Instagram posts', 12, pg_temp.dept('social_media')
from public.services s where s.code = 'social_media';
insert into public.monthly_deliverables (id, brand_id, sow_item_id, month, planned_qty) values
  ('29e80000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000001', '29e80000-0000-4000-8000-000000000004', '2026-12-01', 12);
select is(pg_temp.matrix($q$ update public.monthly_deliverables set delivered_qty = 11, note = 'One post moved (fictional)' where id = '29e80000-0000-4000-8000-000000000005' $q$),
  pg_temp.want('0 0 0 0 0 0 0 42501 1 0 0 0 0 0'), 'D-4: the line''s TL corrects delivered_qty and the note; the SOW''s AM does not (spec @sys/tl, @tl)');
select is(pg_temp.matrix($q$ update public.monthly_deliverables set planned_qty = 6 where id = '29e80000-0000-4000-8000-000000000005' $q$),
  pg_temp.want('0 0 0 0 0 0 0 42501 42501 0 0 0 0 0'), 'D-4: nobody types the planned quantity (the monthly job''s, from the SOW line)');
-- role_profiles.home_page (spec @admin). A value of the P1-T19 home_page check (home/<layout>).
select is(pg_temp.matrix($q$ update public.role_profiles set home_page = 'home/employee_alt' where role = 'employee' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 0 0 0 42501 0 0 1'), 'D-4: the Portal Admin writes home_page (spec @admin, policy aligned); the other writers do not');
select is(pg_temp.matrix($q$ update public.role_profiles set capacity_points_per_week = capacity_points_per_week + 1 where role = 'employee' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 0 0 1 0 0 42501'), 'D-4: and nothing else of role_profiles (Founder, BH and HR keep their columns)');
-- Synced rows: one ad account, campaign and creative on b1; a keyword (written as postgres).
insert into public.ad_accounts (id, brand_id, platform, external_id, name) values
  ('29e90000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'meta', 'r3-act-1', 'Demo foods Meta');
insert into public.ad_campaigns (id, ad_account_id, external_id, name) values
  ('29e90000-0000-4000-8000-000000000002', '29e90000-0000-4000-8000-000000000001', 'r3-cmp-1', 'Winter menu');
insert into public.ad_creatives (id, ad_account_id, external_ad_id, name) values
  ('29e90000-0000-4000-8000-000000000003', '29e90000-0000-4000-8000-000000000001', 'r3-ad-1', 'Soup reel');
select is(
  (select string_agg(q.n || '=' || pg_temp.run_as('a0000000-0000-4000-8000-000000000009', q.sql), ' ' order by q.n)
   from (values
     ('1 campaign planned_launch_on', $q$ update public.ad_campaigns set planned_launch_on = current_date + 3 where id = '29e90000-0000-4000-8000-000000000002' $q$),
     ('2 campaign name', $q$ update public.ad_campaigns set name = 'Renamed' where id = '29e90000-0000-4000-8000-000000000002' $q$),
     ('3 creative name', $q$ update public.ad_creatives set name = 'Renamed' where id = '29e90000-0000-4000-8000-000000000003' $q$),
     ('4 account last_synced_at', $q$ update public.ad_accounts set last_synced_at = now() where id = '29e90000-0000-4000-8000-000000000001' $q$),
     ('5 account connection_status', $q$ update public.ad_accounts set connection_status = 'connected' where id = '29e90000-0000-4000-8000-000000000001' $q$),
     ('6 account daily_cap', $q$ update public.ad_accounts set daily_cap = 100000 where id = '29e90000-0000-4000-8000-000000000001' $q$)) q(n, sql)),
  '1 campaign planned_launch_on=1 2 campaign name=42501 3 creative name=42501 4 account last_synced_at=42501 5 account connection_status=42501 6 account daily_cap=1',
  'D-4: on synced rows the TL changes only the local fields (planned launch, the cap), never the synced ones');
select is(pg_temp.matrix($q$ update public.ad_campaigns set status = 'paused' where id = '29e90000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('0 0 42501 0 0 0 0 0 42501 42501 0 0 0 0'), 'D-4: no writer of the campaign (DMH, TL, Employee) types its synced status');

-- =====================================================================================================
-- 9. 05d: security I-1 and I-2
-- =====================================================================================================
-- I-1: a planted attachments audit row whose before image is a remark the Founder does not read (HR's
-- remark on a person record) and whose after image is a brand the Founder reads. Inserted as postgres
-- (audit rows come only from the trigger; this is the "a job moves an attachment" case).
insert into public.threads (id, record_type, record_id, page_key, record_label, type) values
  ('29ea0000-0000-4000-8000-000000000001', 'person', 'a0000000-0000-4000-8000-000000000010', 'people', 'Employee', 'note');
set local session_replication_role = replica;  -- plant the row past audit_log's own insert check
insert into public.audit_log (actor_id, actor_role, action, table_name, record_id, before, after) values
  (null, null, 'update', 'attachments', gen_random_uuid(),
   '{"record_type": "thread", "record_id": "29ea0000-0000-4000-8000-000000000001"}',
   '{"record_type": "brand", "record_id": "b0000000-0000-4000-8000-000000000001"}');
set local session_replication_role = origin;
select is(
  pg_temp.val_as('a0000000-0000-4000-8000-000000000001', $q$ select public.can_read_audit_content(max(id))::text from public.audit_log where table_name = 'attachments' $q$)
  || ' ' || pg_temp.val_as('a0000000-0000-4000-8000-000000000011', $q$ select count(*)::text from public.threads where id = '29ea0000-0000-4000-8000-000000000001' $q$)
  || ' ' || pg_temp.val_as('a0000000-0000-4000-8000-000000000001', $q$ select count(*)::text from public.threads where id = '29ea0000-0000-4000-8000-000000000001' $q$),
  'false 1 0', 'I-1: an attachment row with a hidden remark in one image and a readable brand in the other is not readable (HR reads the remark; the Founder does not)');
select ok(
  (select p.prosrc ~ '(?s)my not in \(''founder'', ''portal_admin''\).*from public\.audit_log' from pg_proc p where p.oid = 'public.can_read_audit_content(bigint)'::regprocedure),
  'I-2: can_read_audit_content checks the role before it reads the audit row');

select * from finish();
rollback;

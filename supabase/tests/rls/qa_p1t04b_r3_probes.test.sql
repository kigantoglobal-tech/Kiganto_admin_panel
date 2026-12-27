-- QA probes for P1-T04b round 3 (written by the qa-tester): stamps and approval clearing that the round 3
-- tests leave unpinned. Fixtures are fictional, inserted as postgres in this rolled-back transaction.
-- Each "after" value is read in its own statement (a statement does not see what a function called inside
-- it wrote).
begin;
select plan(6);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.keep_as(p uuid, q text) returns text language plpgsql as $$
declare n bigint; res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute q; get diagnostics n = row_count; res := n::text;
  exception when others then res := sqlstate;
  end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create temp table kept (k text primary key, v text) on commit drop;

-- 1. Tasks: submitted_at is stamped at every submission (P1-T14 F2, review turnaround), started_at only
-- the first time. The earlier times are set back as postgres so a re-stamp shows.
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at, status,
                          acknowledged_at, started_at, submitted_at)
select '93e10000-0000-4000-8000-000000000001', 'QA3-K1', 'Employee task', d.id, d.unit_id,
       'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009',
       now() + interval '3 days', 'changes_requested', '2020-01-01', '2020-01-02', '2020-01-03'
from public.departments d where d.code = 'social_media';
insert into kept select 'K1', pg_temp.keep_as('a0000000-0000-4000-8000-000000000010',
  $q$ update public.tasks set status = 'in_progress' where id = '93e10000-0000-4000-8000-000000000001' $q$);
insert into kept select 'K2', pg_temp.keep_as('a0000000-0000-4000-8000-000000000010',
  $q$ update public.tasks set status = 'submitted' where id = '93e10000-0000-4000-8000-000000000001' $q$);
select is((select v from kept where k = 'K1') || ' ' || (select v from kept where k = 'K2') || ' '
          || (select started_at::date::text || ' ' || (submitted_at = now())::text from public.tasks where id = '93e10000-0000-4000-8000-000000000001'),
  '1 1 2020-01-02 true', 'QA r3: a resubmission re-stamps submitted_at; started_at keeps the first start');

-- 2. Decisions: reopening or deferring a decided decision clears decided_at.
insert into kept select 'D1', pg_temp.keep_as('a0000000-0000-4000-8000-000000000002',
  $q$ insert into public.decisions (id, title, owner_id, decider_id, required_by, status, decision)
     values ('93e40000-0000-4000-8000-000000000001', 'QA3', public.current_person_id(), 'a0000000-0000-4000-8000-000000000001', current_date + 3, 'decided', 'Yes') $q$);
select is((select v from kept where k = 'D1') || ' ' || (select (decided_at = now())::text from public.decisions where id = '93e40000-0000-4000-8000-000000000001'),
  '1 true', 'QA r3: the BH files a decision decided; decided_at is the database''s time');
insert into kept select 'D2', pg_temp.keep_as('a0000000-0000-4000-8000-000000000001',
  $q$ update public.decisions set status = 'deferred' where id = '93e40000-0000-4000-8000-000000000001' $q$);
select is((select v from kept where k = 'D2') || ' ' || coalesce((select decided_at::text from public.decisions where id = '93e40000-0000-4000-8000-000000000001'), 'null'),
  '1 null', 'QA r3: deferring a decided decision clears decided_at');

-- 3. Contracts: a re-price, a pause and going on; no approval is needed to go active again (P2-T02, Q-15). Since P5 a pause
-- goes through move_contract, with a day and a reason.
insert into public.contracts (id, brand_id, pricing_model, status, start_on, monthly_fee, approved_by) values
  ('93e30000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'retainer', 'active', current_date, 9000000,
   'a0000000-0000-4000-8000-000000000001');
insert into kept select 'C0', pg_temp.keep_as('a0000000-0000-4000-8000-000000000005',
  $q$ update public.contracts set monthly_fee = 100 where id = '93e30000-0000-4000-8000-000000000001' $q$);
insert into kept select 'C1', pg_temp.keep_as('a0000000-0000-4000-8000-000000000005',
  $q$ with m as (select public.move_contract(c.id, 'pause', c.start_on, 'QA pause', c.updated_at) from public.contracts c where c.id = '93e30000-0000-4000-8000-000000000001') select * from m $q$);
insert into kept select 'C2', pg_temp.keep_as('a0000000-0000-4000-8000-000000000005',
  $q$ with m as (select public.move_contract(c.id, 'resume', c.start_on, 'QA resume', c.updated_at) from public.contracts c where c.id = '93e30000-0000-4000-8000-000000000001') select * from m $q$);
select is((select v from kept where k = 'C0') || ' ' || (select v from kept where k = 'C1') || ' ' || (select v from kept where k = 'C2') || ' '
          || (select status || ' ' || below_billing_rule::text from public.contracts where id = '93e30000-0000-4000-8000-000000000001'),
  '1 1 1 active true', 'QA r3 (P2-T02, Q-15): re-priced, paused and resumed: flagged below the minimum, and active again without an approval');

-- 4. Proposals: an accepted proposal re-priced is revised.
insert into public.proposals (id, opportunity_id, version, status, prepared_by, value, monthly_value, term_months, approved_at, approver_id) values
  ('93e20000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000006', 21, 'accepted',
   'a0000000-0000-4000-8000-000000000009', 18000000, 1500000, 12, now(), 'a0000000-0000-4000-8000-000000000005');
insert into kept select 'P1', pg_temp.keep_as('a0000000-0000-4000-8000-000000000008',
  $q$ update public.proposals set value = 100 where id = '93e20000-0000-4000-8000-000000000001' $q$);
select is((select v from kept where k = 'P1') || ' '
          || (select status::text from public.proposals where id = '93e20000-0000-4000-8000-000000000001'),
  '1 revised', 'QA r3: re-pricing an accepted proposal makes it revised');

-- 5. People: HR's direct role change stamps role_changed_at (not only set_person_role).
-- P1-T20 (QA P1-T04b O-11): Talent leads the talent department, and a department lead keeps the role
-- until the post is handed on; hand it on first, so this checks the role rule alone.
update public.departments set lead_person_id = null where code = 'talent';
insert into kept select 'H1', pg_temp.keep_as('a0000000-0000-4000-8000-000000000011',
  $q$ update public.people set role = 'sales_exec' where id = 'a0000000-0000-4000-8000-000000000012' $q$);
select is((select v from kept where k = 'H1') || ' ' || (select role || ' ' || (role_changed_at = now())::text from public.people where id = 'a0000000-0000-4000-8000-000000000012'),
  '1 sales_exec true', 'QA r3: HR''s direct role change is stamped in role_changed_at');

select * from finish();
rollback;

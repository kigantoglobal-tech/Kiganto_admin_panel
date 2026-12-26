-- P1-T03: Billing module RLS for the 14 seeded users (docs/04 §3 Invoices and payments row:
-- Founder, Business Head, Head of Sales R; AM S W; Finance RW).
--   invoices, payments
-- Fictional rows only, inside a rolled-back transaction. The seed has no invoices or payments.
begin;
select plan(15);

-- ---- sign-in -----------------------------------------------------------------------------------------
-- The seeded people have auth_user_id null. Inside this transaction each one is linked to a fictional
-- auth user id equal to their person id. pg_temp.run_as(person, sql) signs in as that person
-- (request.jwt.claims {"sub": person, "role": "authenticated"} and SET LOCAL ROLE authenticated), runs
-- the statement, always rolls it back, returns to postgres, and answers with the number of rows the
-- statement read or changed, or its SQLSTATE (42501 = refused). pg_temp.matrix(sql) does this for
-- the 14 seeded users in this order: founder, bh (Business Head), dmh (Digital Marketing Head),
-- oh (Operations Head), hos (Head of Sales), exec (Sales executive), ops (Sales Ops),
-- am (Account Manager), tl (Team Lead, social media), emp (Employee, social media), hr, talent,
-- fin (Finance), admin (Portal Admin).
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

select is(
  array(select p.role::text from pg_temp.users u join public.people p on p.id = u.id order by u.n),
  '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance,portal_admin}'::text[],
  'the 14 seeded users hold the 14 roles in the order used below');


-- ---- fixtures the seed lacks (fictional) ---------------------------------------------------------------
-- P1-T04b: every brand's account_manager_id names an Account Manager (the seed moved placeholder-fitness
-- from the Head of Sales to Harish). Here placeholder-fitness is handed to a second fictional Account
-- Manager, so it stays a brand Harish does not manage, as these tests need.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status)
select 'a0000000-0000-4000-8000-000000000016', 'second.am@kigantoglobal.test', 'Second Manager', 'account_manager',
       d.unit_id, d.id, 'a0000000-0000-4000-8000-000000000005', 'active'
from public.departments d where d.code = 'account_management';
update public.brands set account_manager_id = 'a0000000-0000-4000-8000-000000000016'
where id = 'b0000000-0000-4000-8000-000000000005';
-- INV1: demo-foods (AM Harish), tax invoice. INV2: placeholder-fitness (its AM is the second AM).
insert into public.invoices (id, brand_id, kind, period_month, issued_on, due_on, amount, gst, total, status) values
  ('77000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'tax_invoice', '2026-11-01',
   '2026-11-01', '2026-11-08', 15000000, 2700000, 17700000, 'sent'),
  ('77000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000005', 'pro_forma', '2026-12-01',
   '2026-12-01', '2026-12-08', 4000000, 720000, 4720000, 'not_sent');
insert into public.payments (id, invoice_id, amount, received_on, method, reference) values
  ('77100000-0000-4000-8000-000000000001', '77000000-0000-4000-8000-000000000001', 17700000, '2026-11-07', 'bank_transfer', 'T03-REF-1'),
  ('77100000-0000-4000-8000-000000000002', '77000000-0000-4000-8000-000000000002', 2000000, '2026-12-05', 'upi', 'T03-REF-2');

-- ---- reads -------------------------------------------------------------------------------------------
select is(pg_temp.matrix('select 1 from public.invoices'),
  'founder 2 | bh 2 | dmh 0 | oh 0 | hos 2 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0',
  'invoices: Founder, Business Head, Head of Sales, Finance, the brand''s AM');
select is(pg_temp.matrix('select 1 from public.payments'),
  'founder 2 | bh 2 | dmh 0 | oh 0 | hos 2 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0',
  'payments: same as the invoice');

-- ---- writes (each one rolled back) -----------------------------------------------------------------------
select is(pg_temp.matrix($q$ insert into public.invoices (brand_id, kind, amount)
                             values ('b0000000-0000-4000-8000-000000000001', 'pro_forma', 3500000) returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 1 | admin 42501',
  'invoices insert (demo-foods): Finance only (P2-T06 round 2, M-1: the brand''s AM did too before) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.invoices (brand_id, kind, amount)
                             values ('b0000000-0000-4000-8000-000000000005', 'pro_forma', 3500000) returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 1 | admin 42501',
  'invoices insert (placeholder-fitness): Finance only; its AM is the second Account Manager, not Harish (round 2, H1; §3: Head of Sales R) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.invoices set status = 'paid', paid_on = '2026-11-06'
                             where id = '77000000-0000-4000-8000-000000000001' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 42501 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0',
  'invoices update (demo-foods), marking it paid (P2-T06: another date, as its payment already settled it): Finance; the brand''s AM passes RLS but paid_on is Finance''s (P1-T04b round 3, QA D-4); the readers cannot (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.invoices set brand_id = 'b0000000-0000-4000-8000-000000000005'
                             where id = '77000000-0000-4000-8000-000000000001' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 42501 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0',
  'invoices update (move it to a brand the AM does not manage): refused to the AM (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.payments (invoice_id, amount, received_on)
                             values ('77000000-0000-4000-8000-000000000002', 2720000, '2026-12-10') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 1 | admin 42501',
  'payments insert (placeholder-fitness invoice): Finance only (its AM is the second Account Manager, not Harish; round 2, H1) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.payments set reference = 'T03' where id = '77100000-0000-4000-8000-000000000001' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 42501 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0',
  'payments update (demo-foods invoice): Finance; the brand''s AM passes RLS but payments are Finance''s (P1-T04b round 3, QA D-4: spec @finance); the readers cannot (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ delete from public.invoices where id = '77000000-0000-4000-8000-000000000001' $q$),
  pg_temp.everyone('42501'), 'invoices delete: refused for all 14 (G-02)');
select is(pg_temp.matrix($q$ delete from public.payments where id = '77100000-0000-4000-8000-000000000001' $q$),
  pg_temp.everyone('42501'), 'payments delete: refused for all 14 (G-02)');

-- =====================================================================================================
-- Round 2 (security M1): an invoice's contract must be its brand's
-- =====================================================================================================
insert into public.contracts (id, brand_id, pricing_model, status, start_on, monthly_fee) values
  ('77200000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'retainer', 'active', '2026-10-01', 15000000),
  ('77200000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000005', 'retainer', 'paused', '2026-06-01', 4000000);
select is(pg_temp.matrix($q$ insert into public.invoices (brand_id, contract_id, kind, amount)
                             values ('b0000000-0000-4000-8000-000000000001', '77200000-0000-4000-8000-000000000002', 'pro_forma', 100) returning id $q$),
  pg_temp.everyone('42501'),
  'M1: a demo-foods invoice under placeholder-fitness''s contract: refused to all, Finance included');
select is(pg_temp.matrix($q$ insert into public.invoices (brand_id, contract_id, kind, amount)
                             values ('b0000000-0000-4000-8000-000000000001', '77200000-0000-4000-8000-000000000001', 'pro_forma', 100) returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 1 | admin 42501',
  'control: a demo-foods invoice under its own contract: Finance (P2-T06 round 2, M-1: the AM no longer) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.invoices set contract_id = '77200000-0000-4000-8000-000000000002'
                             where id = '77000000-0000-4000-8000-000000000001' $q$),
  'founder 42501 | bh 42501 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 42501 | tl 0 | emp 0 | hr 0 | talent 0 | fin 42501 | admin 0',
  'M1: pointing the demo-foods invoice at another brand''s contract: refused (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');

-- ---- an exited person sees nothing (docs/04 §8 item 7) ------------------------------------------------
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000013';
select is(pg_temp.matrix('select 1 from public.invoices'),
  'founder 2 | bh 2 | dmh 0 | oh 0 | hos 2 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'invoices: the exited Finance user reads nothing');

select * from finish();
rollback;

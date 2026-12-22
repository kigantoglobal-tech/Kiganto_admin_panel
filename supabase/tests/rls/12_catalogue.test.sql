-- P1-T03: Catalogue module RLS for the 14 seeded users (docs/04 §3 Contracts and fees, SOW rows;
-- §6 contract fees).
--   services, contracts, contract_services, sows, sow_items, monthly_deliverables
-- Fictional rows only, inside a rolled-back transaction. The seed has no contracts, SOWs or
-- monthly deliverables: they are added here.
begin;
select plan(34);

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
-- Contracts give delivery teams their reach (docs/04 §4): a live line whose service belongs to a
-- department or unit someone reaches.
--   K1 demo-foods (b1), active: social_media (Agency, social media), video_production (Studio)
--   K2 sample-skincare (b3), draft: web_development (Tech), performance_marketing (Agency), social_media
--   K3 placeholder-fitness (b5), ended: social_media (an ended contract gives no reach)
insert into public.contracts (id, brand_id, pricing_model, status, start_on, monthly_fee, one_time_fee, performance_terms) values
  ('7c000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'retainer', 'active', '2026-10-01', 15000000, null, null),
  ('7c000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000003', 'hybrid', 'draft', '2027-01-01', 11000000, 2500000, '{"bonus_pct": 5}'),
  ('7c000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000005', 'retainer', 'ended', '2026-01-01', 4000000, null, null);
insert into public.contract_services (id, contract_id, service_id, monthly_fee, one_time_fee)
select v.id::uuid, v.contract_id::uuid, s.id, v.monthly_fee, v.one_time_fee
from (values
  ('7c500000-0000-4000-8000-000000000001', '7c000000-0000-4000-8000-000000000001', 'social_media', 9000000, null),
  ('7c500000-0000-4000-8000-000000000002', '7c000000-0000-4000-8000-000000000001', 'video_production', 6000000, null),
  ('7c500000-0000-4000-8000-000000000003', '7c000000-0000-4000-8000-000000000002', 'web_development', null, 2500000),
  ('7c500000-0000-4000-8000-000000000004', '7c000000-0000-4000-8000-000000000002', 'performance_marketing', 6000000, null),
  ('7c500000-0000-4000-8000-000000000005', '7c000000-0000-4000-8000-000000000002', 'social_media', 5000000, null),
  ('7c500000-0000-4000-8000-000000000006', '7c000000-0000-4000-8000-000000000003', 'social_media', 4000000, null)
) as v(id, contract_id, code, monthly_fee, one_time_fee)
join public.services s on s.code = v.code;
-- SOWs (none in the seed). S1: demo-foods, under K1, signed, with a social media line and a Studio
-- line. S2: before the brand exists (brand_id null), for OPP-0006 (AM Harish), with a Tech line.
insert into public.sows (id, brand_id, opportunity_id, contract_id, version, status) values
  ('75000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', null,
   '7c000000-0000-4000-8000-000000000001', 1, 'signed'),
  ('75000000-0000-4000-8000-000000000002', null, 'c0000000-0000-4000-8000-000000000006', null, 1, 'draft');
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, owner_department_id)
select v.id::uuid, v.sow_id::uuid, s.id, v.deliverable, v.qty, d.id
from (values
  ('75100000-0000-4000-8000-000000000001', '75000000-0000-4000-8000-000000000001', 'social_media', 'Instagram posts', 12, 'social_media'),
  ('75100000-0000-4000-8000-000000000002', '75000000-0000-4000-8000-000000000001', 'video_production', 'Product videos', 2, 'studio'),
  ('75100000-0000-4000-8000-000000000003', '75000000-0000-4000-8000-000000000002', 'web_development', 'Store rebuild', 1, 'tech')
) as v(id, sow_id, code, deliverable, qty, dept)
join public.services s on s.code = v.code
join public.departments d on d.code = v.dept;
insert into public.monthly_deliverables (id, brand_id, sow_item_id, month, planned_qty) values
  ('75200000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', '75100000-0000-4000-8000-000000000001', '2026-12-01', 12),
  ('75200000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', '75100000-0000-4000-8000-000000000002', '2026-12-01', 2);

-- ---- reads -------------------------------------------------------------------------------------------
select is(pg_temp.matrix('select 1 from public.services'),
  pg_temp.everyone((select count(*)::text from public.services)), 'services: everyone reads the catalogue');
select is(pg_temp.matrix('select 1 from public.contracts'),
  'founder 3 | bh 3 | dmh 0 | oh 0 | hos 3 | exec 0 | ops 0 | am 2 | tl 0 | emp 0 | hr 0 | talent 0 | fin 3 | admin 0',
  'contracts rows: Founder, Business Head, Head of Sales, Finance, the brand''s AM');
select is(pg_temp.matrix('select 1 from public.contracts_public where monthly_fee is not null'),
  'founder 3 | bh 3 | dmh 0 | oh 0 | hos 3 | exec 0 | ops 0 | am 2 | tl 0 | emp 0 | hr 0 | talent 0 | fin 3 | admin 0',
  'contracts.monthly_fee: the fee audience');
select is(pg_temp.matrix('select 1 from public.contracts_public where one_time_fee is not null'),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0',
  'contracts.one_time_fee: the fee audience');
select is(pg_temp.matrix('select 1 from public.contracts_public where performance_terms is not null'),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0',
  'contracts.performance_terms: the fee audience');
select is(pg_temp.matrix('select 1 from public.contract_services'),
  'founder 6 | bh 6 | dmh 5 | oh 5 | hos 6 | exec 0 | ops 0 | am 5 | tl 5 | emp 2 | hr 0 | talent 0 | fin 6 | admin 0',
  'contract_services rows: the fee audience plus the delivery teams of the brand; not Sales Ops');
select is(pg_temp.matrix('select 1 from public.contract_services_public where service_name is not null and brand_id is not null'),
  'founder 6 | bh 6 | dmh 5 | oh 5 | hos 6 | exec 0 | ops 0 | am 5 | tl 5 | emp 2 | hr 0 | talent 0 | fin 6 | admin 0',
  'contract_services_public: delivery teams see the brand and the service names');
select is(pg_temp.matrix('select 1 from public.contract_services_public where monthly_fee is not null'),
  'founder 5 | bh 5 | dmh 0 | oh 0 | hos 5 | exec 0 | ops 0 | am 4 | tl 0 | emp 0 | hr 0 | talent 0 | fin 5 | admin 0',
  'contract_services.monthly_fee: the fee audience only');
select is(pg_temp.matrix('select 1 from public.contract_services_public where one_time_fee is not null'),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0',
  'contract_services.one_time_fee: the fee audience only');
select is(pg_temp.matrix('select 1 from public.sows'),
  'founder 2 | bh 2 | dmh 1 | oh 2 | hos 2 | exec 0 | ops 0 | am 2 | tl 1 | emp 1 | hr 0 | talent 0 | fin 2 | admin 0',
  'sows: Founder, Business Head, Head of Sales, Finance all; DMH, OH, AM, Team Lead, Employee scoped; Sales none');
select is(pg_temp.matrix('select 1 from public.sow_items'),
  'founder 3 | bh 3 | dmh 2 | oh 3 | hos 3 | exec 0 | ops 0 | am 3 | tl 2 | emp 2 | hr 0 | talent 0 | fin 3 | admin 0',
  'sow_items: same as the SOW');
select is(pg_temp.matrix('select 1 from public.monthly_deliverables'),
  'founder 2 | bh 2 | dmh 2 | oh 2 | hos 2 | exec 0 | ops 2 | am 2 | tl 2 | emp 2 | hr 0 | talent 0 | fin 2 | admin 0',
  'monthly_deliverables: same as the brand');

-- ---- hidden columns are not selectable from the base tables, by anyone ---------------------------------
select is(pg_temp.matrix('select monthly_fee from public.contracts'), pg_temp.everyone('42501'),
  'contracts.monthly_fee: refused on the base table for all 14');
select is(pg_temp.matrix('select one_time_fee from public.contracts'), pg_temp.everyone('42501'),
  'contracts.one_time_fee: refused on the base table for all 14');
select is(pg_temp.matrix('select performance_terms from public.contracts'), pg_temp.everyone('42501'),
  'contracts.performance_terms: refused on the base table for all 14');
select is(pg_temp.matrix('select monthly_fee from public.contract_services'), pg_temp.everyone('42501'),
  'contract_services.monthly_fee: refused on the base table for all 14');
select is(pg_temp.matrix('select one_time_fee from public.contract_services'), pg_temp.everyone('42501'),
  'contract_services.one_time_fee: refused on the base table for all 14');

-- ---- writes (each one rolled back) -----------------------------------------------------------------------
select is(pg_temp.matrix($q$ update public.services set description = 'T03' where code = 'social_media' $q$),
  'founder 0 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 1',
  'services update: Business Head and Portal Admin');
select is(pg_temp.matrix($q$ insert into public.contracts (brand_id, pricing_model, start_on, monthly_fee)
                             values ('b0000000-0000-4000-8000-000000000002', 'retainer', '2027-01-01', 5000000) $q$),
  'founder 42501 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 1 | admin 42501',
  'contracts insert: Business Head, Head of Sales, Finance (Founder and AM read only)');
select is(pg_temp.matrix($q$ update public.contracts set payment_terms_days = 10 where id = '7c000000-0000-4000-8000-000000000001' $q$),
  'founder 0 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0',
  'contracts update: Business Head, Head of Sales, Finance');
select is(pg_temp.matrix($q$ insert into public.contract_services (contract_id, service_id, monthly_fee)
                             select '7c000000-0000-4000-8000-000000000001', id, 3500000 from public.services where code = 'seo_ai_search' $q$),
  'founder 42501 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 1 | admin 42501',
  'contract_services insert: Business Head, Head of Sales, Finance');
select is(pg_temp.matrix($q$ update public.contract_services set end_on = '2027-06-30' where id = '7c500000-0000-4000-8000-000000000001' $q$),
  'founder 0 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0',
  'contract_services update: Business Head, Head of Sales, Finance');
select is(pg_temp.matrix($q$ insert into public.sows (opportunity_id, status) values ('c0000000-0000-4000-8000-000000000004', 'draft') $q$),
  'founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'sows insert (for OPP-0004): the opportunity''s AM only');
select is(pg_temp.matrix($q$ update public.sows set reporting_cadence = 'weekly' where id = '75000000-0000-4000-8000-000000000001' $q$),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'sows update: the brand''s AM only');
select is(pg_temp.matrix($q$ insert into public.sow_items (sow_id, service_id, deliverable, owner_department_id)
                             select '75000000-0000-4000-8000-000000000001', s.id, 'T03 stories', d.id
                             from public.services s, public.departments d
                             where s.code = 'social_media' and d.code = 'social_media' $q$),
  'founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 1 | tl 1 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'sow_items insert (a social media line): the AM and the social media Team Lead');
select is(pg_temp.matrix($q$ insert into public.sow_items (sow_id, service_id, deliverable, owner_department_id)
                             select '75000000-0000-4000-8000-000000000001', s.id, 'T03 landing page', d.id
                             from public.services s, public.departments d
                             where s.code = 'web_development' and d.code = 'tech' $q$),
  'founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'sow_items insert (a Tech line): the AM, not the social media Team Lead');
select is(pg_temp.matrix($q$ update public.sow_items set quantity_per_month = 20 where id = '75100000-0000-4000-8000-000000000001' $q$),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 1 | tl 1 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'sow_items update (the social media line): the AM and the social media Team Lead');
select is(pg_temp.matrix($q$ update public.sow_items set quantity_per_month = 3 where id = '75100000-0000-4000-8000-000000000002' $q$),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'sow_items update (the Studio line): the AM, not the social media Team Lead');
select is(pg_temp.matrix($q$ update public.monthly_deliverables set delivered_qty = 10, note = 'T03'
                             where id = '75200000-0000-4000-8000-000000000001' $q$),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 1 | tl 1 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'monthly_deliverables update (the social media line): the SOW''s AM and the line''s Team Lead (§3 SOW: AM and Team Lead S W)');
select is(pg_temp.matrix($q$ update public.monthly_deliverables set delivered_qty = 1 where id = '75200000-0000-4000-8000-000000000002' $q$),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'monthly_deliverables update (the Studio line): the SOW''s AM; not the social media Team Lead');
select is(pg_temp.matrix($q$ insert into public.monthly_deliverables (brand_id, sow_item_id, month)
                             values ('b0000000-0000-4000-8000-000000000001', '75100000-0000-4000-8000-000000000001', '2027-01-01') $q$),
  pg_temp.everyone('42501'), 'monthly_deliverables insert: nobody signed in (the monthly job writes them)');
select is(pg_temp.matrix($q$ delete from public.contracts where id = '7c000000-0000-4000-8000-000000000001' $q$),
  pg_temp.everyone('42501'), 'contracts delete: refused for all 14 (G-02)');

-- ---- an exited person sees nothing (docs/04 §8 item 7) ------------------------------------------------
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000010';
select is(pg_temp.matrix('select 1 from public.sows'),
  'founder 2 | bh 2 | dmh 1 | oh 2 | hos 2 | exec 0 | ops 0 | am 2 | tl 1 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0',
  'sows: the exited Employee reads nothing');

select * from finish();
rollback;

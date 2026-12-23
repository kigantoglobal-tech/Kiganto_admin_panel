-- P1-T03: Clients module RLS for the 14 seeded users (docs/04 §3 Brands row, §4 can_see_brand,
-- §6 client contacts).
--   brands, brand_contacts, brand_members, brand_links, client_issues
-- Fictional rows only, inside a rolled-back transaction. The seed has no contracts: the ones that
-- give delivery teams their reach are added here.
begin;
select plan(31);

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


-- ---- brands from the seed alone ---------------------------------------------------------------------
-- The seed has no contracts, so delivery reach comes only from AM and membership rows.
select is(pg_temp.matrix('select 1 from public.brands'),
  'founder 6 | bh 6 | dmh 1 | oh 0 | hos 6 | exec 0 | ops 6 | am 6 | tl 4 | emp 3 | hr 0 | talent 0 | fin 6 | admin 0',
  'brands, seed only: Founder, Business Head, Head of Sales, Sales Ops, Finance all; AM own; members their brands');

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
-- Arun (mock-motors) is the billing contact: Finance sees his email and phone, and no one else's.
insert into public.brand_contacts (id, brand_id, name, designation, email, phone, is_billing) values
  ('7b300000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Riya Contact', 'Marketing lead',
   'riya.contact@demo-foods.test', '+91-00000-20001', false),
  ('7b300000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000004', 'Arun Contact', 'Dealer principal',
   'arun.contact@mock-motors.test', '+91-00000-20002', true),
  ('7b300000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000006', 'Lab Contact', 'Internal owner',
   'lab.contact@demo-internal-lab.test', '+91-00000-20003', false);
insert into public.brand_links (id, brand_id, kind, label, url) values
  ('7b100000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'drive_folder', 'Drive', 'https://drive.example.test/demo-foods'),
  ('7b100000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000005', 'website', 'Site', 'https://placeholder-fitness.example');
insert into public.client_issues (id, brand_id, raised_on, channel, summary) values
  ('7b200000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', now() - interval '1 day', 'email',
   'Content approval delayed (T03 test)'),
  ('7b200000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000006', now() - interval '2 hours', 'whatsapp',
   'Internal brief unclear (T03 test)');

select is(pg_temp.matrix('select 1 from public.brands'),
  'founder 6 | bh 6 | dmh 3 | oh 2 | hos 6 | exec 0 | ops 6 | am 6 | tl 5 | emp 3 | hr 0 | talent 0 | fin 6 | admin 0',
  'brands with contracts: DMH adds Agency-served brands, OH Studio and Tech (grants), the Team Lead social media brands; not the ended contract''s brand; the Employee''s home department adds nothing');

-- Exceptions: an observer membership (Talent on demo-foods), a live brand grant (HR on mock-motors),
-- an expired brand grant (Portal Admin on test-threads) and an ended membership (Employee on
-- mock-motors).
insert into public.brand_members (id, brand_id, person_id, role_on_brand, department_id, from_date, to_date) values
  ('7b000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000012',
   'observer', null, current_date - 5, null),
  ('7b000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000010',
   'executor', (select id from public.departments where code = 'social_media'), current_date - 60, current_date - 30);
insert into public.access_grants (id, person_id, scope_type, scope_id, reason, expires_at) values
  ('7b000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000011', 'brand',
   'b0000000-0000-4000-8000-000000000004', 'HR case on Mock Motors (T03 test)', now() + interval '7 days'),
  ('7b000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000014', 'brand',
   'b0000000-0000-4000-8000-000000000002', 'Expired cover (T03 test)', now() - interval '1 day');

-- ---- reads -------------------------------------------------------------------------------------------
select is(pg_temp.matrix('select 1 from public.brands'),
  'founder 6 | bh 6 | dmh 3 | oh 2 | hos 6 | exec 0 | ops 6 | am 6 | tl 5 | emp 3 | hr 1 | talent 1 | fin 6 | admin 0',
  'brands with exceptions: the observer and the live grant see their brand; the expired grant and the ended membership give nothing');
select is(pg_temp.matrix('select 1 from public.brand_contacts'),
  'founder 3 | bh 3 | dmh 2 | oh 1 | hos 3 | exec 0 | ops 3 | am 3 | tl 3 | emp 2 | hr 1 | talent 1 | fin 3 | admin 0',
  'brand_contacts rows: same as the brand');
select is(pg_temp.matrix('select 1 from public.brand_contacts_public where email is not null'),
  'founder 3 | bh 3 | dmh 1 | oh 0 | hos 3 | exec 0 | ops 0 | am 3 | tl 3 | emp 2 | hr 0 | talent 0 | fin 1 | admin 0',
  'brand_contacts.email: members except observers, the brand''s AM, Head of Sales, Founder, Business Head; Finance the billing contact only');
select is(pg_temp.matrix('select 1 from public.brand_contacts_public where phone is not null'),
  'founder 3 | bh 3 | dmh 1 | oh 0 | hos 3 | exec 0 | ops 0 | am 3 | tl 3 | emp 2 | hr 0 | talent 0 | fin 1 | admin 0',
  'brand_contacts.phone: members except observers, the brand''s AM, Head of Sales, Founder, Business Head; Finance the billing contact only');
select is(pg_temp.matrix('select email from public.brand_contacts'), pg_temp.everyone('42501'),
  'brand_contacts.email: refused on the base table for all 14');
select is(pg_temp.matrix('select phone from public.brand_contacts'), pg_temp.everyone('42501'),
  'brand_contacts.phone: refused on the base table for all 14');
select is(pg_temp.matrix('select 1 from public.brand_members'),
  'founder 15 | bh 15 | dmh 8 | oh 5 | hos 15 | exec 0 | ops 15 | am 15 | tl 14 | emp 10 | hr 3 | talent 4 | fin 15 | admin 0',
  'brand_members: same as the brand (ended memberships stay visible as history)');
select is(pg_temp.matrix('select 1 from public.brand_links'),
  'founder 2 | bh 2 | dmh 1 | oh 1 | hos 2 | exec 0 | ops 2 | am 2 | tl 1 | emp 1 | hr 0 | talent 1 | fin 2 | admin 0',
  'brand_links: same as the brand');
select is(pg_temp.matrix('select 1 from public.client_issues'),
  'founder 2 | bh 2 | dmh 1 | oh 0 | hos 2 | exec 0 | ops 2 | am 2 | tl 2 | emp 2 | hr 0 | talent 0 | fin 2 | admin 0',
  'client_issues: same as the brand');

-- ---- writes (each one rolled back) -----------------------------------------------------------------------
select is(pg_temp.matrix($q$ insert into public.brands (slug, name, account_manager_id)
                             values ('t03-brand', 'T03 Brand', 'a0000000-0000-4000-8000-000000000008') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'brands insert: Founder, Business Head, Head of Sales');
select is(pg_temp.matrix($q$ update public.brands set notes = 'T03' where id = 'b0000000-0000-4000-8000-000000000001' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 42501 | admin 0',
  'brands update (demo-foods): Founder, Business Head, Head of Sales, its AM; readers cannot; Finance reaches the row for legal_name and gstin only (P1-T04b), so notes is refused (42501)');
select is(pg_temp.matrix($q$ update public.brands set notes = 'T03' where id = 'b0000000-0000-4000-8000-000000000006' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 42501 | admin 0',
  'brands update (demo-internal-lab): the top, the Head of Sales and its AM (the seed named the DMH until P1-T04b); Finance reaches the row for legal_name and gstin only, so notes is refused (42501)');
select is(pg_temp.matrix($q$ update public.brands set account_manager_id = 'a0000000-0000-4000-8000-000000000005'
                             where id = 'b0000000-0000-4000-8000-000000000001' $q$),
  'founder 42501 | bh 42501 | dmh 0 | oh 0 | hos 42501 | exec 0 | ops 0 | am 42501 | tl 0 | emp 0 | hr 0 | talent 0 | fin 42501 | admin 0',
  'brands update (hand the brand to the Head of Sales): refused for every writer since P1-T04b, the Head of Sales is not an Account Manager (handing to an AM: 27_column_guards)');
select is(pg_temp.matrix($q$ insert into public.brand_contacts (brand_id, name, email)
                             values ('b0000000-0000-4000-8000-000000000001', 'T03 Contact', 't03.contact@demo-foods.test') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'brand_contacts insert: the brand''s writers');
select is(pg_temp.matrix($q$ update public.brand_contacts set phone = '+91-00000-29999' where id = '7b300000-0000-4000-8000-000000000001' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'brand_contacts update: the brand''s writers');
select is(pg_temp.matrix($q$ insert into public.brand_members (brand_id, person_id, role_on_brand, department_id)
                             select 'b0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000010', 'executor', d.id
                             from public.departments d where d.code = 'social_media' returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'brand_members insert (a social media executor on mock-motors): the brand''s writers only (§3 Brands: Team Lead S, read)');
select is(pg_temp.matrix($q$ insert into public.brand_members (brand_id, person_id, role_on_brand, department_id)
                             select 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000006', 'executor', d.id
                             from public.departments d where d.code = 'social_media' returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'brand_members insert (someone from another department): the brand''s writers only');
select is(pg_temp.matrix($q$ insert into public.brand_links (brand_id, kind, url)
                             values ('b0000000-0000-4000-8000-000000000001', 'website', 'https://demo-foods.example/t03') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'brand_links insert (demo-foods): the brand''s writers only; the Team Lead who sees it cannot');
select is(pg_temp.matrix($q$ insert into public.brand_links (brand_id, kind, url)
                             values ('b0000000-0000-4000-8000-000000000005', 'website', 'https://placeholder-fitness.example/t03') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'brand_links insert (placeholder-fitness): the top, the Head of Sales and its AM (the Head of Sales until P1-T04b)');
select is(pg_temp.matrix($q$ insert into public.client_issues (brand_id, raised_on, summary)
                             values ('b0000000-0000-4000-8000-000000000002', now(), 'T03 issue') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 1 | exec 42501 | ops 42501 | am 1 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'client_issues insert: the brand''s writers');
select is(pg_temp.matrix($q$ update public.client_issues set status = 'responded', responded_at = now()
                             where id = '7b200000-0000-4000-8000-000000000002' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 1 | exec 0 | ops 0 | am 1 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'client_issues update (demo-internal-lab): its writers, its AM included (the DMH until P1-T04b, now a reviewer member); the Team Lead who sees it cannot');
select is(pg_temp.matrix($q$ delete from public.brands where id = 'b0000000-0000-4000-8000-000000000001' $q$),
  pg_temp.everyone('42501'), 'brands delete: refused for all 14 (G-02)');

-- =====================================================================================================
-- Round 2 (security H1): brands.account_manager_id gives AM reach only to an Account Manager
-- =====================================================================================================
-- steer(writer, write, viewer, read): the writer's statement is kept while the viewer runs the read,
-- then both are undone. Answer: '<rows the write changed, or its SQLSTATE> then <rows the read saw>'.
create function pg_temp.steer(w uuid, wq text, v uuid, rq text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', w, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      execute wq;
      get diagnostics n = row_count;
      res := n::text;
    exception when others then res := sqlstate;
    end;
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    res := res || ' then ' || pg_temp.run_as(v, rq);
    raise exception using errcode = 'XT004', message = res;  -- undo the write
  exception when sqlstate 'XT004' then
    res := sqlerrm;
  end;
  return res;
end $$;

select is(pg_temp.steer('a0000000-0000-4000-8000-000000000005',
            $q$ update public.brands set account_manager_id = 'a0000000-0000-4000-8000-000000000006' where id = 'b0000000-0000-4000-8000-000000000001' $q$,
            'a0000000-0000-4000-8000-000000000006', 'select 1 from public.contracts_public where monthly_fee is not null'),
  '42501 then 0', 'H1 (security H5h): the Head of Sales cannot name the Sales executive AM of demo-foods (P1-T04b guard_account_manager); the executive sees no fee');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000005',
            $q$ update public.brands set account_manager_id = 'a0000000-0000-4000-8000-000000000014' where id = 'b0000000-0000-4000-8000-000000000001' $q$,
            'a0000000-0000-4000-8000-000000000014', 'select 1 from public.brands'),
  '42501 then 0', 'H1: the Portal Admin cannot be named AM of demo-foods (P1-T04b) and sees no brand');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000005',
            $q$ update public.brands set account_manager_id = 'a0000000-0000-4000-8000-000000000014' where id = 'b0000000-0000-4000-8000-000000000001' $q$,
            'a0000000-0000-4000-8000-000000000014', 'select 1 from public.brand_contacts_public where email is not null'),
  '42501 then 0', 'H1: the Portal Admin cannot be named AM of demo-foods (P1-T04b) and sees no client contact');
select is(pg_temp.steer('a0000000-0000-4000-8000-000000000005',
            $q$ update public.brands set account_manager_id = 'a0000000-0000-4000-8000-000000000008' where id = 'b0000000-0000-4000-8000-000000000005' $q$,
            'a0000000-0000-4000-8000-000000000008',
            $q$ select 1 from public.contracts_public where brand_id = 'b0000000-0000-4000-8000-000000000005' and monthly_fee is not null $q$),
  '1 then 1', 'control: an Account Manager named AM of placeholder-fitness sees its fee');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003',
            $q$ select 1 where public.manages_brand('b0000000-0000-4000-8000-000000000006') or public.can_edit_brand('b0000000-0000-4000-8000-000000000006') $q$),
  '0', 'H1: the DMH, a reviewer member of demo-internal-lab (its AM until P1-T04b), neither manages nor edits it (reads it as a member)');

-- ---- an exited person sees nothing (docs/04 §8 item 7) ------------------------------------------------
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000010';
select is(pg_temp.matrix('select 1 from public.brands'),
  'founder 6 | bh 6 | dmh 3 | oh 2 | hos 6 | exec 0 | ops 6 | am 6 | tl 5 | emp 0 | hr 1 | talent 1 | fin 6 | admin 0',
  'brands: the exited Employee reads nothing');

select * from finish();
rollback;

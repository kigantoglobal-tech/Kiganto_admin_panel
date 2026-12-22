-- P1-T03: Organisation module RLS for the 14 seeded users (docs/04 §3 People rows, spec rls notes).
--   business_units, departments, people, people_private, people_costs, access_grants, delegations,
--   allowed_email_domains, holidays, sectors, studio_categories
-- Fictional rows only, inside a rolled-back transaction.
begin;
select plan(56);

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
insert into public.people_private (person_id, personal_email, personal_phone, date_of_birth, emergency_contact,
                                   documents_complete, documents_due_on) values
  ('a0000000-0000-4000-8000-000000000010', 'jai.home@mail.test', '+91-00000-10010', '1999-01-01',
   'Fictional contact one', false, '2027-01-15'),
  ('a0000000-0000-4000-8000-000000000012', 'lokesh.home@mail.test', '+91-00000-10012', '1990-02-02',
   'Fictional contact two', true, '2027-01-20');
insert into public.people_costs (id, person_id, monthly_cost, effective_from) values
  ('7e000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 4000000, '2026-04-01'),
  ('7e000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000009', 9000000, '2026-04-01');
-- A brand grant for the Employee (the seed has the Operations Head's two unit grants).
insert into public.access_grants (id, person_id, scope_type, scope_id, reason, granted_by) values
  ('7e000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000010', 'brand',
   'b0000000-0000-4000-8000-000000000004', 'Cover on Mock Motors (T03 test)', 'a0000000-0000-4000-8000-000000000002');
-- D1: Team Lead to Employee, active. D2: Talent to Sales executive, ended.
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on) values
  ('7e000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010',
   work.local_date(now()) - 1, work.local_date(now()) + 5),
  ('7e000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000012', 'a0000000-0000-4000-8000-000000000006',
   work.local_date(now()) - 30, work.local_date(now()) - 20);
insert into public.holidays (day, name) values ('2027-01-26', 'Republic Day (T03 test)') on conflict (day) do nothing;
insert into public.sectors (id, code, name) values ('7e000000-0000-4000-8000-000000000006', 't03_sector', 'T03 sector');
insert into public.studio_categories (id, code, name)
values ('7e000000-0000-4000-8000-000000000007', 't03_category', 'T03 category');

-- ---- reads -------------------------------------------------------------------------------------------
select is(pg_temp.matrix('select 1 from public.business_units'),
  pg_temp.everyone((select count(*)::text from public.business_units)), 'business_units: everyone reads every unit');
select is(pg_temp.matrix('select 1 from public.departments'),
  pg_temp.everyone((select count(*)::text from public.departments)), 'departments: everyone reads every department');
select is(pg_temp.matrix('select 1 from public.people'),
  pg_temp.everyone((select count(*)::text from public.people)), 'people: everyone reads the directory');
select is(pg_temp.matrix('select 1 from public.people_private'),
  'founder 2 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 0 | admin 0',
  'people_private rows: HR and the Founder only');
select is(pg_temp.matrix('select 1 from public.people_private_public where personal_email is not null'),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 0 | admin 0',
  'people_private.personal_email: HR only');
select is(pg_temp.matrix('select 1 from public.people_private_public where personal_phone is not null'),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 0 | admin 0',
  'people_private.personal_phone: HR only');
select is(pg_temp.matrix('select 1 from public.people_private_public where date_of_birth is not null'),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 0 | admin 0',
  'people_private.date_of_birth: HR only');
select is(pg_temp.matrix('select 1 from public.people_private_public where emergency_contact is not null'),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 0 | admin 0',
  'people_private.emergency_contact: HR only');
select is(pg_temp.matrix('select 1 from public.people_private_public where documents_due_on is not null'),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 0 | admin 0',
  'people_private.documents_due_on: HR only');
select is(pg_temp.matrix('select 1 from public.people_private_public where documents_complete is not null'),
  'founder 2 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 0 | admin 0',
  'people_private.documents_complete: HR and the Founder (the Founder''s only field)');
select is(pg_temp.matrix('select 1 from public.people_costs'),
  'founder 2 | bh 2 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0',
  'people_costs rows: Founder, Business Head, Finance');
select is(pg_temp.matrix('select 1 from public.people_costs_public where monthly_cost is not null'),
  'founder 2 | bh 2 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 2 | admin 0',
  'people_costs.monthly_cost: Founder, Business Head, Finance');
select is(pg_temp.matrix('select 1 from public.access_grants'),
  'founder 3 | bh 3 | dmh 0 | oh 2 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 1 | hr 0 | talent 0 | fin 0 | admin 3',
  'access_grants: own grants; Founder, Business Head, Portal Admin read all');
select is(pg_temp.matrix('select 1 from public.delegations'),
  'founder 2 | bh 2 | dmh 1 | oh 0 | hos 1 | exec 1 | ops 0 | am 0 | tl 1 | emp 1 | hr 2 | talent 1 | fin 0 | admin 0',
  'delegations: both people, their managers, HR, Founder, Business Head');
select is(pg_temp.matrix('select 1 from public.allowed_email_domains'),
  (select format('founder %s | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin %s',
                 count(*), count(*)) from public.allowed_email_domains),
  'allowed_email_domains: Portal Admin and Founder');
select is(pg_temp.matrix('select 1 from public.holidays'),
  pg_temp.everyone((select count(*)::text from public.holidays)), 'holidays: everyone reads');
select is(pg_temp.matrix('select 1 from public.sectors'),
  pg_temp.everyone((select count(*)::text from public.sectors)), 'sectors: everyone reads');
select is(pg_temp.matrix('select 1 from public.studio_categories'),
  pg_temp.everyone((select count(*)::text from public.studio_categories)), 'studio_categories: everyone reads');

-- ---- hidden columns are not selectable from the base tables, by anyone ---------------------------------
select is(pg_temp.matrix('select personal_email from public.people_private'), pg_temp.everyone('42501'),
  'people_private.personal_email: refused on the base table for all 14');
select is(pg_temp.matrix('select personal_phone from public.people_private'), pg_temp.everyone('42501'),
  'people_private.personal_phone: refused on the base table for all 14');
select is(pg_temp.matrix('select date_of_birth from public.people_private'), pg_temp.everyone('42501'),
  'people_private.date_of_birth: refused on the base table for all 14');
select is(pg_temp.matrix('select emergency_contact from public.people_private'), pg_temp.everyone('42501'),
  'people_private.emergency_contact: refused on the base table for all 14');
select is(pg_temp.matrix('select documents_due_on from public.people_private'), pg_temp.everyone('42501'),
  'people_private.documents_due_on: refused on the base table for all 14');
select is(pg_temp.matrix('select monthly_cost from public.people_costs'), pg_temp.everyone('42501'),
  'people_costs.monthly_cost: refused on the base table for all 14');
select is(pg_temp.matrix('select auth_user_id from public.people'), pg_temp.everyone('42501'),
  'people.auth_user_id: not readable by any of the 14 (LOG.md P1-T03 decision 6)');

-- ---- writes (each one rolled back) -----------------------------------------------------------------------
select is(pg_temp.matrix($q$ insert into public.business_units (code, name) values ('t03_unit', 'T03 unit') $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 1',
  'business_units insert: Founder, Business Head, Portal Admin');
select is(pg_temp.matrix($q$ update public.business_units set tagline = 'T03' where code = 'agency' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 1',
  'business_units update: Founder, Business Head, Portal Admin');
select is(pg_temp.matrix($q$ insert into public.departments (unit_id, code, name)
                             select id, 't03_dept', 'T03 department' from public.business_units where code = 'agency' $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 1 | talent 42501 | fin 42501 | admin 1',
  'departments insert: Founder, Business Head, HR, Portal Admin');
select is(pg_temp.matrix($q$ update public.departments set active = true where code = 'seo' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 1 | talent 0 | fin 0 | admin 1',
  'departments update: Founder, Business Head, HR, Portal Admin');
select is(pg_temp.matrix($q$ insert into public.people (work_email, full_name, role, unit_id)
                             select 't03.new@kigantoglobal.test', 'T03 New', 'employee', id
                             from public.business_units where code = 'agency' $q$),
  'founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 1 | talent 42501 | fin 42501 | admin 42501',
  'people insert: HR only (docs/04 §3 People directory)');
select is(pg_temp.matrix($q$ update public.people set location = 'T03' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 1 | talent 0 | fin 0 | admin 0',
  'people update (an employee): HR only; nobody edits their own row through the directory');
select is(pg_temp.matrix($q$ update public.people set location = 'T03' where id = 'a0000000-0000-4000-8000-000000000011' $q$),
  pg_temp.everyone('0'), 'people update (HR''s own row): not by HR, nor anyone else');
select is(pg_temp.matrix($q$ update public.people set location = 'T03' where id = 'a0000000-0000-4000-8000-000000000002' $q$),
  pg_temp.everyone('0'), 'people update (the Business Head''s row): nobody, HR included');
select is(pg_temp.matrix($q$ update public.people set location = 'T03' where id = 'a0000000-0000-4000-8000-000000000001' $q$),
  pg_temp.everyone('0'), 'people update (the Founder''s row): nobody, the Founder included');
select is(pg_temp.matrix($q$ update public.people set role = 'business_head' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0',
  'people update (make someone Business Head): HR refused by the check, nobody else reaches the row');
select is(pg_temp.matrix($q$ update public.people set role = 'founder' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0',
  'people update (make someone Founder): HR refused by the check, nobody else reaches the row');
select is(pg_temp.matrix($q$ update public.people set auth_user_id = null where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  pg_temp.everyone('42501'), 'people update of auth_user_id: refused for all 14 (only the P1-T06 trigger links accounts)');
select is(pg_temp.matrix($q$ insert into public.people (work_email, full_name, role, unit_id, auth_user_id)
                             select 't03.link@kigantoglobal.test', 'T03 Link', 'employee', id,
                                    '7e000000-0000-4000-8000-0000000000aa'
                             from public.business_units where code = 'agency' $q$),
  pg_temp.everyone('42501'), 'people insert with auth_user_id: refused for all 14');
select is(pg_temp.matrix($q$ insert into public.people_private (person_id) values ('a0000000-0000-4000-8000-000000000009') $q$),
  'founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 1 | talent 42501 | fin 42501 | admin 42501',
  'people_private insert: HR only');
select is(pg_temp.matrix($q$ update public.people_private set documents_complete = true where person_id = 'a0000000-0000-4000-8000-000000000010' $q$),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 1 | talent 0 | fin 0 | admin 0',
  'people_private update: HR only (the Founder reads, never writes)');
select is(pg_temp.matrix($q$ insert into public.people_costs (person_id, monthly_cost, effective_from)
                             values ('a0000000-0000-4000-8000-000000000011', 5000000, '2027-01-01') $q$),
  'founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 1 | admin 42501',
  'people_costs insert: Finance only');
select is(pg_temp.matrix($q$ update public.people_costs set monthly_cost = 4100000 where person_id = 'a0000000-0000-4000-8000-000000000010' $q$),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 1 | admin 0',
  'people_costs update: Finance only');
select is(pg_temp.matrix($q$ insert into public.access_grants (person_id, scope_type, scope_id)
                             values ('a0000000-0000-4000-8000-000000000010', 'brand', 'b0000000-0000-4000-8000-000000000002') $q$),
  pg_temp.everyone('42501'), 'access_grants insert: nobody directly (approved access requests only)');
select is(pg_temp.matrix($q$ update public.access_grants set reason = 'T03' $q$),
  pg_temp.everyone('0'), 'access_grants update: nobody directly');
select is(pg_temp.matrix($q$ insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on)
                             values ('a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000012',
                                     current_date, current_date + 1) $q$),
  'founder 1 | bh 1 | dmh 1 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 1 | emp 42501 | hr 1 | talent 42501 | fin 42501 | admin 42501',
  'delegations insert (from the Team Lead): the Team Lead, their line, HR, Founder, Business Head');
select is(pg_temp.matrix($q$ update public.delegations set ends_on = ends_on + 1 where id = '7e000000-0000-4000-8000-000000000004' $q$),
  'founder 1 | bh 1 | dmh 1 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 1 | emp 0 | hr 1 | talent 0 | fin 0 | admin 0',
  'delegations update: not the person it is delegated to');
select is(pg_temp.matrix($q$ insert into public.allowed_email_domains (domain) values ('t03.example.test') $q$),
  'founder 1 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 1',
  'allowed_email_domains insert: Portal Admin and Founder');
select is(pg_temp.matrix($q$ insert into public.holidays (day, name) values ('2027-03-03', 'T03 holiday') $q$),
  'founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 1 | talent 42501 | fin 42501 | admin 42501',
  'holidays insert: HR only');
select is(pg_temp.matrix($q$ insert into public.sectors (code, name) values ('t03_sector_2', 'T03 sector 2') $q$),
  'founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 1',
  'sectors insert: Portal Admin only');
select is(pg_temp.matrix($q$ insert into public.studio_categories (code, name) values ('t03_category_2', 'T03 category 2') $q$),
  pg_temp.everyone('42501'), 'studio_categories insert: nobody while no seeded Team Lead reaches Studio');
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000009' where code = 'studio';
select is(pg_temp.matrix($q$ insert into public.studio_categories (code, name) values ('t03_category_2', 'T03 category 2') $q$),
  'founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 1 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'studio_categories insert: the Team Lead once they lead Studio');
select is(pg_temp.matrix($q$ update public.studio_categories set name = 'T03 renamed' where id = '7e000000-0000-4000-8000-000000000007' $q$),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 1 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'studio_categories update: the Studio Team Lead only');
select is(pg_temp.matrix($q$ delete from public.people where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  pg_temp.everyone('42501'), 'people delete: refused for all 14 (G-02)');

-- ---- an exited person sees nothing (docs/04 §8 item 7) ------------------------------------------------
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000010';
select is(pg_temp.matrix('select 1 from public.business_units'),
  replace(pg_temp.everyone((select count(*)::text from public.business_units)), 'emp ' || (select count(*) from public.business_units), 'emp 0'),
  'business_units: the exited Employee reads nothing');
select is(pg_temp.matrix('select 1 from public.people'),
  replace(pg_temp.everyone((select count(*)::text from public.people)), 'emp ' || (select count(*) from public.people), 'emp 0'),
  'people: the exited Employee reads nothing');

select * from finish();
rollback;

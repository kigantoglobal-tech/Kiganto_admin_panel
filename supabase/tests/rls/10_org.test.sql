-- P1-T03: Organisation module RLS for the 14 seeded users (docs/04 §3 People rows, spec rls notes).
--   business_units, departments, people, people_private, people_costs, access_grants, delegations,
--   allowed_email_domains, holidays, sectors, studio_categories
-- Fictional rows only, inside a rolled-back transaction.
begin;
select plan(98);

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
  'founder 2 | bh 2 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 2 | admin 0',
  'people_costs rows: Founder, Business Head, Finance, HR (user decision 2026-12-23, P1-T18 round 2)');
select is(pg_temp.matrix('select 1 from public.people_costs_public where monthly_cost is not null'),
  'founder 2 | bh 2 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 2 | talent 0 | fin 2 | admin 0',
  'people_costs.monthly_cost: Founder, Business Head, Finance, HR (user decision 2026-12-23)');
select is(pg_temp.matrix('select 1 from public.access_grants'),
  'founder 3 | bh 3 | dmh 0 | oh 2 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 1 | hr 0 | talent 0 | fin 0 | admin 3',
  'access_grants: own grants; Founder, Business Head, Portal Admin read all');
select is(pg_temp.matrix('select 1 from public.delegations'),
  'founder 2 | bh 2 | dmh 0 | oh 0 | hos 0 | exec 1 | ops 0 | am 0 | tl 1 | emp 1 | hr 2 | talent 1 | fin 0 | admin 0',
  'delegations: both people, HR, Founder, Business Head; not the manager line (P1-T17 round 2, L-1 / BUILD_PLAN D-5: HR writes manager_id)');
select is(pg_temp.matrix('select 1 from public.allowed_email_domains'),
  (select format('founder %s | bh %s | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin %s',
                 count(*), count(*), count(*)) from public.allowed_email_domains),
  'allowed_email_domains: Portal Admin and Founder (P2-T11: the Business Head too)');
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
select is(pg_temp.matrix($q$ insert into public.business_units (code, name) values ('t03_unit', 'T03 unit') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 1',
  'business_units insert: Founder, Business Head, Portal Admin');
select is(pg_temp.matrix($q$ update public.business_units set tagline = 'T03' where code = 'agency' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 1',
  'business_units update: Founder, Business Head, Portal Admin');
select is(pg_temp.matrix($q$ insert into public.departments (unit_id, code, name)
                             select id, 't03_dept', 'T03 department' from public.business_units where code = 'agency' returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 1 | talent 42501 | fin 42501 | admin 1',
  'departments insert: Founder, Business Head, HR, Portal Admin');
select is(pg_temp.matrix($q$ update public.departments set active = true where code = 'seo' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 1 | talent 0 | fin 0 | admin 1',
  'departments update: Founder, Business Head, HR, Portal Admin');
select is(pg_temp.matrix($q$ insert into public.people (work_email, full_name, role, unit_id)
                             select 't03.new@kigantoglobal.test', 'T03 New', 'employee', id
                             from public.business_units where code = 'agency' returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 1 | talent 42501 | fin 42501 | admin 42501',
  'people insert: HR only (docs/04 §3 People directory) (P2-T11: the Founder and the Business Head too)');
-- P1-T04b: people_update now reaches one's own row (avatar_url only) and, for a Team Lead, the people
-- of their line (capacity_points_per_week only); every other column is refused there by
-- guard_people_self (42501) instead of the row being out of reach (0). 27_column_guards tests the allowed
-- columns.
select is(pg_temp.matrix($q$ update public.people set location = 'T03' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 42501 | emp 42501 | hr 1 | talent 0 | fin 0 | admin 0',
  'people update (an employee): HR only; nobody edits their own row through the directory (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.people set location = 'T03' where id = 'a0000000-0000-4000-8000-000000000011' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0', 'people update (HR''s own row): not by HR (42501 since P1-T04b: on one''s own row only avatar_url), nor anyone else (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.people set location = 'T03' where id = 'a0000000-0000-4000-8000-000000000002' $q$),
  'founder 0 | bh 42501 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0', 'people update (the Business Head''s row): nobody, HR included (the BH itself 42501 since P1-T04b: own row, avatar_url only)');
select is(pg_temp.matrix($q$ update public.people set location = 'T03' where id = 'a0000000-0000-4000-8000-000000000001' $q$),
  'founder 42501 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0', 'people update (the Founder''s row): nobody, the Founder included (42501 since P1-T04b: own row, avatar_url only)');
select is(pg_temp.matrix($q$ update public.people set role = 'business_head' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  'founder 42501 | bh 42501 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 42501 | emp 42501 | hr 42501 | talent 0 | fin 0 | admin 0',
  'people update (make someone Business Head): HR refused by the check, nobody else reaches the row (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(pg_temp.matrix($q$ update public.people set role = 'founder' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  'founder 42501 | bh 42501 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 42501 | emp 42501 | hr 42501 | talent 0 | fin 0 | admin 0',
  'people update (make someone Founder): HR refused by the check, nobody else reaches the row (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(pg_temp.matrix($q$ update public.people set auth_user_id = null where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  pg_temp.everyone('42501'), 'people update of auth_user_id: refused for all 14 (only the P1-T06 trigger links accounts)');
select is(pg_temp.matrix($q$ insert into public.people (work_email, full_name, role, unit_id, auth_user_id)
                             select 't03.link@kigantoglobal.test', 'T03 Link', 'employee', id,
                                    '7e000000-0000-4000-8000-0000000000aa'
                             from public.business_units where code = 'agency' returning id $q$),
  pg_temp.everyone('42501'), 'people insert with auth_user_id: refused for all 14');
select is(pg_temp.matrix($q$ insert into public.people_private (person_id) values ('a0000000-0000-4000-8000-000000000009') returning person_id $q$),
  'founder 42501 | bh 42501 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 1 | talent 42501 | fin 42501 | admin 42501',
  'people_private insert: HR only');
select is(pg_temp.matrix($q$ update public.people_private set documents_complete = true where person_id = 'a0000000-0000-4000-8000-000000000010' $q$),
  'founder 0 | bh 0 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 1 | talent 0 | fin 0 | admin 0',
  'people_private update: HR only (the Founder reads, never writes)');
select is(pg_temp.matrix($q$ insert into public.people_costs (person_id, monthly_cost, effective_from)
                             values ('a0000000-0000-4000-8000-000000000011', 5000000, '2027-01-01') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 1 | talent 42501 | fin 1 | admin 42501',
  'people_costs insert: Finance and HR (user decision 2026-12-23) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.people_costs set monthly_cost = 4100000 where person_id = 'a0000000-0000-4000-8000-000000000010' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 1 | talent 0 | fin 1 | admin 0',
  'people_costs update: Finance and HR (mirrors Finance''s write rights; user decision 2026-12-23) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.access_grants (person_id, scope_type, scope_id)
                             values ('a0000000-0000-4000-8000-000000000010', 'brand', 'b0000000-0000-4000-8000-000000000002') returning id $q$),
  pg_temp.everyone('42501'), 'access_grants insert: nobody directly (approved access requests only)');
select is(pg_temp.matrix($q$ update public.access_grants set reason = 'T03' $q$),
  pg_temp.everyone('42501'), 'access_grants update: nobody directly (no UPDATE grant since P1-T07 round 2, security M-1: refused, not 0 rows)');
select is(pg_temp.matrix($q$ insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on)
                             values ('a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000012',
                                     current_date, current_date + 1) returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 1 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'delegations insert (from the Team Lead, covering everything): the Team Lead, Founder, Business Head; not HR (P1-T17 round 2, H-1: HR writes remarks-only cover for others) and not their line (round 3, M-R2-1)');
select is(pg_temp.matrix($q$ update public.delegations set ends_on = ends_on + 1 where id = '7e000000-0000-4000-8000-000000000004' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 1 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0',
  'delegations update (extending a cover of everything): the delegator, Founder, Business Head; HR only ends such a cover early (P1-T17 round 2, H-1); not the delegate or the line (round 3, M-R2-1)');
select is(pg_temp.matrix($q$ insert into public.allowed_email_domains (domain) values ('t03.example.test') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 1',
  'allowed_email_domains insert: Portal Admin and Founder (P2-T11: the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.holidays (day, name) values ('2027-03-03', 'T03 holiday') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 1 | talent 42501 | fin 42501 | admin 42501',
  'holidays insert: HR only (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.sectors (code, name) values ('t03_sector_2', 'T03 sector 2') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 1',
  'sectors insert: Portal Admin only (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.studio_categories (code, name) values ('t03_category_2', 'T03 category 2') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501', 'studio_categories insert: nobody while no seeded Team Lead reaches Studio (P2-T11: the Founder and the Business Head too)');
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000009' where code = 'studio';
select is(pg_temp.matrix($q$ insert into public.studio_categories (code, name) values ('t03_category_2', 'T03 category 2') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 1 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'studio_categories insert: the Team Lead once they lead Studio (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.studio_categories set name = 'T03 renamed' where id = '7e000000-0000-4000-8000-000000000007' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 1 | emp 0 | hr 0 | talent 0 | fin 0 | admin 0',
  'studio_categories update: the Studio Team Lead only (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ delete from public.people where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  pg_temp.everyone('42501'), 'people delete: refused for all 14 (G-02)');

-- =====================================================================================================
-- Round 2 (security H2, M2, L2): reach from posts, column guards, delegations, people guard
-- =====================================================================================================
-- dept(code) and unit(code): 1 when the signed-in person reaches it through my_department_ids or
-- my_unit_ids, else 0.
create function pg_temp.dept(code text) returns text language sql as $$
  select format('select 1 from public.departments d where d.code = %L and d.id = any (public.my_department_ids())', code) $$;
create function pg_temp.unit(code text) returns text language sql as $$
  select format('select 1 from public.business_units u where u.code = %L and u.id = any (public.my_unit_ids())', code) $$;

-- ---- H2 routes through the column guards: refused unless Founder or Business Head ------------------
-- P1-T04b: the TL already leads social media, so its own name is a no-op (1 row); departments_update
-- now lets the lead in for daily_update_fields only (27_column_guards).
select is(pg_temp.matrix($q$ update public.departments set lead_person_id = public.current_person_id() where code = 'social_media' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 1 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 42501',
  'H2: making yourself lead of social media: HR and the Portal Admin refused by guard_lead_person_id (42501)');
select is(pg_temp.matrix($q$ update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000009' where code = 'seo' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 42501',
  'H2: naming anyone lead of a department: Founder and Business Head only (docs/04 §7)');
select is(pg_temp.matrix($q$ update public.business_units set head_person_id = public.current_person_id() where code = 'agency' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 0 | talent 0 | fin 0 | admin 42501',
  'H2: making yourself head of the agency unit: the Portal Admin refused by guard_head_person_id (42501)');
select is(pg_temp.matrix($q$ insert into public.departments (unit_id, code, name, lead_person_id)
                             select unit_id, 'r2_probe', 'R2 probe', public.current_person_id()
                             from public.services where code = 'content_creation' returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'H2: a new department led by yourself: Founder and Business Head only (HR and the Portal Admin refused by the guard)');

-- ---- H2 fix 1: a lead or head counts only for the role that holds the post --------------------------
-- The rows below are written as postgres, as if a guard had been bypassed: the helpers alone must still
-- give nothing.
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000014' where code = 'social_media';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000014', pg_temp.dept('social_media')), '0',
  'H2: the Portal Admin named lead of social media reaches nothing (a led department counts for a Team Lead only)');
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000011' where code = 'social_media';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011', pg_temp.dept('social_media')), '0',
  'H2: HR named lead of social media reaches nothing');
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000009' where code = 'social_media';
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000009' where code = 'seo';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009', pg_temp.dept('seo')), '1',
  'control: the Team Lead named lead of seo reaches it');
update public.business_units set head_person_id = 'a0000000-0000-4000-8000-000000000014' where code = 'studio';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000014', pg_temp.unit('studio')), '0',
  'H2: the Portal Admin named head of the studio unit reaches nothing (a headed unit counts for DMH and OH only)');
update public.business_units set head_person_id = 'a0000000-0000-4000-8000-000000000003' where code = 'studio';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000003', pg_temp.unit('studio')), '1',
  'control: the Digital Marketing Head named head of the studio unit reaches it');

-- ---- H2 and L2: delegated reach needs a delegator who holds it, and covers including approvals --------
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('7e000000-0000-4000-8000-000000000021', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000012',
   work.local_date(now()) - 1, work.local_date(now()) + 3, '{remarks,alerts}');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000012', pg_temp.dept('social_media')), '0',
  'L2: a Team Lead delegation covering remarks and alerts only passes on no department');
update public.delegations set covers = '{approvals}' where id = '7e000000-0000-4000-8000-000000000021';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000012', pg_temp.dept('social_media')), '1',
  'control: the same delegation covering approvals passes on the Team Lead''s department');
update public.people set employment_status = 'exited' where id = 'a0000000-0000-4000-8000-000000000009';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000012', pg_temp.dept('social_media')), '0',
  'H2: a delegation from an exited Team Lead passes on nothing');
update public.people set employment_status = 'active' where id = 'a0000000-0000-4000-8000-000000000009';
update public.people set exit_on = work.local_date(now()) - 1 where id = 'a0000000-0000-4000-8000-000000000009';
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000012', pg_temp.dept('social_media')), '0',
  'H2 (round 3): a delegation from a Team Lead whose exit_on has passed passes on nothing (auth_hooks.person_has_access)');
update public.people set exit_on = null where id = 'a0000000-0000-4000-8000-000000000009';
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000014' where code = 'seo';
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('7e000000-0000-4000-8000-000000000022', 'a0000000-0000-4000-8000-000000000014', 'a0000000-0000-4000-8000-000000000013',
   work.local_date(now()) - 1, work.local_date(now()) + 3, '{approvals}');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000013', pg_temp.dept('seo')), '0',
  'H2: a delegation from someone who leads a department without the Team Lead role passes on nothing');
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers) values
  ('7e000000-0000-4000-8000-000000000023', 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000011',
   work.local_date(now()) - 1, work.local_date(now()) + 30, '{remarks}');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000011', pg_temp.unit('agency')), '0',
  'H2 (security H3a fixture): a DMH delegation to HR covering remarks passes on no unit');
update public.departments set lead_person_id = null where code = 'seo';
update public.business_units set head_person_id = null where code = 'studio';

-- ---- H2: who may write delegations ------------------------------------------------------------------
select is(pg_temp.matrix($q$ insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
                             values ('a0000000-0000-4000-8000-000000000003', public.current_person_id(),
                                     current_date - 1, current_date + 30, '{approvals}') returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501',
  'H2 (security H3a): a delegation from the DMH naming yourself as delegate: Founder and Business Head only');
select is(pg_temp.matrix($q$ insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
                             values ('a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000014',
                                     current_date - 1, current_date + 30, '{approvals}') returning id $q$),
  pg_temp.everyone('42501'),
  'H2 (security H3c): nobody names the Portal Admin as a delegate (P1-T17 round 2, M-1: the guard refuses the Portal Admin on either side)');
select is(pg_temp.matrix($q$ insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on)
                             values (public.current_person_id(), 'a0000000-0000-4000-8000-000000000010',
                                     current_date, current_date + 1) returning id $q$),
  'founder 1 | bh 1 | dmh 1 | oh 1 | hos 1 | exec 1 | ops 1 | am 1 | tl 1 | emp 42501 | hr 1 | talent 1 | fin 1 | admin 42501',
  'H2: your own delegation to the Employee: everyone but the Portal Admin (HR again since P1-T17; the Employee would name themselves)');
select is(pg_temp.matrix($q$ update public.delegations set to_person_id = public.current_person_id()
                             where id = '7e000000-0000-4000-8000-000000000004' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 42501 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0',
  'H2: re-pointing a delegation to yourself: Founder and Business Head only (HR, who may write it since P1-T17, is refused naming themself)');

-- ---- M2: the people guard (HR writes people; roles with reach need the Founder or Business Head) --------
select is(pg_temp.matrix($q$ update public.people set role = 'sales_head' where id = 'a0000000-0000-4000-8000-000000000014' $q$),
  'founder 42501 | bh 42501 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 42501',
  'M2 (security H4): HR makes the Portal Admin Head of Sales: refused by guard_people; the only Portal Admin stays one for the Founder and the Business Head too (P4-T09 keep_last_holder)');
select is(pg_temp.matrix($q$ update public.people set role = 'hr' where id = 'a0000000-0000-4000-8000-000000000012' $q$),
  'founder 42501 | bh 42501 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 42501 | talent 42501 | fin 0 | admin 0',
  'M2 (security H4): HR makes Talent an HR user: refused (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(
  (select string_agg(r || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000011',
             format('update public.people set role = %L where id = %L', r, 'a0000000-0000-4000-8000-000000000010')), ', ' order by r)
   from unnest(enum_range(null::public.app_role)::text[]) r),
  'account_manager 42501, business_head 42501, digital_marketing_head 42501, employee 1, finance 42501, founder 42501, hr 42501, operations_head 42501, portal_admin 42501, sales_exec 1, sales_head 42501, sales_ops 42501, talent 1, team_lead 42501',
  'M2: HR may give the Employee only employee, sales_exec or talent; every other role needs the Founder or Business Head');
select is(pg_temp.matrix($q$ insert into public.people (work_email, full_name, role, unit_id)
                             select 'r2.lead@kigantoglobal.test', 'R2 Lead', 'team_lead', id
                             from public.business_units where code = 'agency' returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501', 'M2: HR creating a Team Lead: refused (the policy refuses everyone else) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.people (work_email, full_name, role, unit_id)
                             select 'r2.talent@kigantoglobal.test', 'R2 Talent', 'talent', id
                             from public.business_units where code = 'shared' returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 1 | talent 42501 | fin 42501 | admin 42501',
  'M2: HR creating a Talent user: allowed (P2-T11: the Founder and the Business Head too)');
-- P1-T04b: people_update now lets a person reach their own row (avatar only) and a Team Lead the people
-- of their line (capacity only): where they used to see 0 rows they are now refused by guard_people_self
-- (42501). The TL is already the Employee's manager here, so its own name is a no-op (1 row).
select is(pg_temp.matrix($q$ update public.people set manager_id = public.current_person_id() where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 1 | emp 42501 | hr 42501 | talent 0 | fin 0 | admin 0',
  'M2 (security H11): HR making themselves the Employee''s manager: refused (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.people (work_email, full_name, role, unit_id, manager_id)
                             select 'r2.report@kigantoglobal.test', 'R2 Report', 'employee', id, public.current_person_id()
                             from public.business_units where code = 'shared' returning id $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 42501 | hos 42501 | exec 42501 | ops 42501 | am 42501 | tl 42501 | emp 42501 | hr 42501 | talent 42501 | fin 42501 | admin 42501', 'M2: HR creating a person who reports to HR: refused (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.people set manager_id = 'a0000000-0000-4000-8000-000000000003' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 42501 | emp 42501 | hr 1 | talent 0 | fin 0 | admin 0',
  'M2: HR moving the Employee to another manager (not HR): allowed (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.people set department_id = (select id from public.departments where code = 'seo')
                             where id = 'a0000000-0000-4000-8000-000000000009' $q$),
  'founder 42501 | bh 42501 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 42501 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0',
  'M2: HR moving the Team Lead to another department (home department reach): refused (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(pg_temp.matrix($q$ update public.people set unit_id = (select id from public.business_units where code = 'studio')
                             where id = 'a0000000-0000-4000-8000-000000000003' $q$),
  'founder 1 | bh 1 | dmh 42501 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0',
  'M2: HR moving the Digital Marketing Head to another unit (home unit reach): refused (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.people set department_id = (select id from public.departments where code = 'seo')
                             where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 42501 | emp 42501 | hr 1 | talent 0 | fin 0 | admin 0',
  'M2: HR moving the Employee to another department: allowed (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.people set role = 'employee' where id = 'a0000000-0000-4000-8000-000000000008' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 42501 | tl 0 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0',
  'M2 (round 3, security L-R2-1): HR taking a post-holding role away (AM to Employee): refused (P2-T11: the Founder and the Business Head too)');

-- =====================================================================================================
-- Round 3 (security M-R2-1 and L-R2-1, QA F01)
-- =====================================================================================================
-- chain(steps): each step is 'person|sql'. The steps run in order, each signed in as its person, and
-- each keeps its effect for the next. The answer is the row count or SQLSTATE of every step, joined by
-- spaces; then everything is undone.
create function pg_temp.chain(steps text[]) returns text language plpgsql as $$
declare
  s text;
  n bigint;
  res text := '';
begin
  begin
    foreach s in array steps loop
      perform set_config('request.jwt.claims',
        json_build_object('sub', split_part(s, '|', 1), 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      begin
        execute substr(s, position('|' in s) + 1);
        get diagnostics n = row_count;
        res := res || n::text || ' ';
      exception when others then
        res := res || sqlstate || ' ';
      end;
      execute 'reset role';
      perform set_config('request.jwt.claims', '', true);
    end loop;
    raise exception using errcode = 'XT005', message = rtrim(res);
  exception when sqlstate 'XT005' then
    res := sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- ---- M-R2-1: only the delegator (or the top) writes a delegation -----------------------------------
select is(pg_temp.chain(array[
    'a0000000-0000-4000-8000-000000000011|update public.people set manager_id = ''a0000000-0000-4000-8000-000000000012'' where id = ''a0000000-0000-4000-8000-000000000009''',
    'a0000000-0000-4000-8000-000000000012|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000011'', work.local_date(now()), work.local_date(now()) + 1, ''{approvals}'')',
    'a0000000-0000-4000-8000-000000000011|select 1 from public.departments d where d.code = ''social_media'' and d.id = any (public.my_department_ids())']),
  '42501 42501 0',
  'M-R2-1 (QA C15): HR puts the Team Lead under Talent (refused since P1-T04 round 2, H-1: a post holder''s manager is the top''s); Talent''s delegation of the Team Lead''s approvals to HR is refused; HR reaches no department (brands: 12_catalogue)');
select is(pg_temp.chain(array[
    'a0000000-0000-4000-8000-000000000011|update public.people set manager_id = ''a0000000-0000-4000-8000-000000000006'' where id = ''a0000000-0000-4000-8000-000000000009''',
    'a0000000-0000-4000-8000-000000000006|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000014'', work.local_date(now()), work.local_date(now()) + 1, ''{approvals}'')',
    'a0000000-0000-4000-8000-000000000014|select 1 from public.departments d where d.code = ''social_media'' and d.id = any (public.my_department_ids())']),
  '42501 42501 0',
  'M-R2-1 (security A4b): HR puts the Team Lead under the Sales executive (refused since P1-T04 round 2, H-1); its delegation to the Portal Admin is refused; the Portal Admin reaches no department');
select is(pg_temp.chain(array[
    'a0000000-0000-4000-8000-000000000014|select 1 from public.departments d where d.code = ''social_media'' and d.id = any (public.my_department_ids())',
    'a0000000-0000-4000-8000-000000000009|insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers) values (''a0000000-0000-4000-8000-000000000009'', ''a0000000-0000-4000-8000-000000000014'', work.local_date(now()), work.local_date(now()) + 1, ''{approvals}'')',
    'a0000000-0000-4000-8000-000000000014|select 1 from public.departments d where d.code = ''social_media'' and d.id = any (public.my_department_ids())']),
  '0 42501 0',
  'P1-T17 round 2, M-1: even the Team Lead''s own delegation of approvals to the Portal Admin is refused, so the Portal Admin never reaches social media');

-- ---- L-R2-1: HR changes a role only between employee, sales_exec and talent --------------------------
select is(pg_temp.matrix($q$ update public.people set role = 'employee' where id = 'a0000000-0000-4000-8000-000000000009' $q$),
  'founder 42501 | bh 42501 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 42501 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0',
  'L-R2-1: HR demoting the Team Lead to Employee: refused (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(pg_temp.matrix($q$ update public.people set role = 'employee', department_id = (select id from public.departments where code = 'seo')
                             where id = 'a0000000-0000-4000-8000-000000000009' $q$),
  'founder 42501 | bh 42501 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 42501 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0',
  'L-R2-1: HR demoting and moving the Team Lead in one statement: refused (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(pg_temp.matrix($q$ update public.people set role = 'employee' where id = 'a0000000-0000-4000-8000-000000000003' $q$),
  'founder 42501 | bh 42501 | dmh 42501 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0',
  'L-R2-1: HR demoting the Digital Marketing Head: refused (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
-- P1-T20 (QA P1-T04b O-11): Talent leads the talent department, and a department lead keeps the role
-- until the post is handed on; hand it on first, so this checks the role rule alone.
update public.departments set lead_person_id = null where code = 'talent';
select is(pg_temp.matrix($q$ update public.people set role = 'employee' where id = 'a0000000-0000-4000-8000-000000000012' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 1 | talent 42501 | fin 0 | admin 0',
  'control: HR changing Talent to Employee (both in HR''s set): allowed (P2-T11: the Founder and the Business Head too)');
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000012' where code = 'talent';

-- ---- QA F01: work_email, which sign-in uses to link a person, changes only before linking ----------------
-- J1: a joiner not yet linked (Employee). J2: a Finance joiner not yet linked.
insert into public.people (id, work_email, full_name, role, unit_id)
select '7e000000-0000-4000-8000-000000000031', 'r3.joiner@kigantoglobal.test', 'R3 Joiner', 'employee', id
from public.business_units where code = 'shared';
insert into public.people (id, work_email, full_name, role, unit_id)
select '7e000000-0000-4000-8000-000000000032', 'r3.finance@kigantoglobal.test', 'R3 Finance', 'finance', id
from public.business_units where code = 'shared';
select is(pg_temp.matrix($q$ update public.people set work_email = 'r3.joiner2@kigantoglobal.test' where id = '7e000000-0000-4000-8000-000000000031' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 1 | talent 0 | fin 0 | admin 0',
  'F01: HR corrects the work email of an Employee not yet linked: allowed (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.people set work_email = 'r3.other@kigantoglobal.test' where id = 'a0000000-0000-4000-8000-000000000010' $q$),
  'founder 42501 | bh 42501 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 42501 | emp 42501 | hr 42501 | talent 0 | fin 0 | admin 0',
  'F01: HR changing the work email of a linked Employee: refused (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(pg_temp.matrix($q$ update public.people set work_email = 'r3.other@kigantoglobal.test' where id = '7e000000-0000-4000-8000-000000000032' $q$),
  'founder 1 | bh 1 | dmh 0 | oh 0 | hos 0 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0',
  'F01: HR changing the work email of a Finance joiner not yet linked: refused (role outside HR''s set) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.people set work_email = 'r3.other@kigantoglobal.test' where id = 'a0000000-0000-4000-8000-000000000005' $q$),
  'founder 42501 | bh 42501 | dmh 0 | oh 0 | hos 42501 | exec 0 | ops 0 | am 0 | tl 0 | emp 0 | hr 42501 | talent 0 | fin 0 | admin 0',
  'F01 (QA): HR changing the Head of Sales'' work email: refused (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');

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

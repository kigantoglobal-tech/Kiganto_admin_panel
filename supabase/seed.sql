-- Kiganto OS local and staging seed. FICTIONAL DATA ONLY (G-13): every person, brand, prospect,
-- email address and link below is made up. Never loaded in production (deploy-prod uses --no-seed).
--
-- Load order (supabase/config.jsonc db.seed.sql_paths): ./seed/reference.sql first (units,
-- departments, services, settings, role profiles), then this file. Nothing here re-creates
-- reference rows; units and departments are looked up by code.
--
-- Determinism:
--   * ids are fixed UUIDs, by prefix: a = people, b = brands, c = opportunities, d = tasks,
--     e = brand_members, f = access_grants; keys are fixed (KG-0001.., OPP-0001.., KG-1001..).
--   * dates are fixed offsets from "today in Asia/Kolkata" at the moment the seed runs
--     (d0 = (now() at time zone 'Asia/Kolkata')::date). Due dates, overdue work, days in stage
--     and "today" on the home pages therefore look the same after every reset. Past events use
--     offsets of -1 day or more so no event time lies in the future.
--   * every insert is "on conflict do nothing", so the file can be re-run safely.
--
-- people.auth_user_id stays null: P1-T06 links it at first sign-in.
-- Money is paise (bigint). Times are timestamptz built from Asia/Kolkata wall-clock times.

-- ---------------------------------------------------------------------------------------------
-- Guard (P1-T23, P1-T01 security M1): this must stay the FIRST statement. It raises when the
-- database is marked 'production' (migrations 23_staging_guards, 42_environment_mark), so nothing below
-- runs there; a database without the function (no migrations) fails here too. Staging is marked
-- 'staging' (docs/11-staging-setup.md step 5). scripts/seed-guard.test.mjs pins it.
-- ---------------------------------------------------------------------------------------------
select private.refuse_on_production('supabase/seed.sql');

-- ---------------------------------------------------------------------------------------------
-- Sign-in domain for the fictional people. Reserved test TLD, never a real domain.
-- ---------------------------------------------------------------------------------------------
insert into public.allowed_email_domains (domain) values ('kigantoglobal.test')
on conflict (domain) do nothing;

-- ---------------------------------------------------------------------------------------------
-- People: one per app_role (14). Reporting lines (manager_id):
--   Founder
--   └─ Business Head
--      ├─ Digital Marketing Head ── Team Lead (social media) ── Employee
--      ├─ Operations Head
--      ├─ Head of Sales ── Sales executive, Sales Ops, Account Manager
--      ├─ HR ── Talent
--      ├─ Finance
--      └─ Portal Admin
-- daily_update_required and capacity_points_per_week come from role_profiles (reference.sql).
-- employee_code: KG-#### (Q-41).
-- created_at is the day before: a daily update is owed from the day after somebody was added (work.in_panel_on).
-- ---------------------------------------------------------------------------------------------
insert into public.people (
  id, work_email, full_name, display_name, role, unit_id, department_id, manager_id,
  designation, employee_code, employment_status, employment_type, joined_on, location,
  daily_update_required, capacity_points_per_week, created_at
)
select v.id::uuid, v.work_email, v.full_name, v.display_name, v.role::public.app_role, u.id, d.id,
       v.manager_id::uuid, v.designation, v.employee_code, 'active', 'full_time',
       a.d0 - v.joined_days_ago, 'Head office', rp.daily_update_required, rp.capacity_points_per_week,
       now() - interval '1 day'
from (values
  ('a0000000-0000-4000-8000-000000000001', 'asha.test@kigantoglobal.test',   'Asha Test',   'Asha T.',   'founder',                'management', 'management',         null,                                   'Founder',                      'KG-0001', 2200),
  ('a0000000-0000-4000-8000-000000000002', 'bharat.test@kigantoglobal.test', 'Bharat Test', 'Bharat T.', 'business_head',          'management', 'management',         'a0000000-0000-4000-8000-000000000001', 'Business Head',                'KG-0002', 2000),
  ('a0000000-0000-4000-8000-000000000003', 'chitra.test@kigantoglobal.test', 'Chitra Test', 'Chitra T.', 'digital_marketing_head', 'agency',     null,                 'a0000000-0000-4000-8000-000000000002', 'Digital Marketing Head',       'KG-0003', 1500),
  ('a0000000-0000-4000-8000-000000000004', 'dev.test@kigantoglobal.test',    'Dev Test',    'Dev T.',    'operations_head',        'management', 'management',         'a0000000-0000-4000-8000-000000000002', 'Operations Head',              'KG-0004', 900),
  ('a0000000-0000-4000-8000-000000000005', 'esha.test@kigantoglobal.test',   'Esha Test',   'Esha T.',   'sales_head',             'shared',     'sales',              'a0000000-0000-4000-8000-000000000002', 'Head of Sales',                'KG-0005', 1300),
  ('a0000000-0000-4000-8000-000000000006', 'farhan.test@kigantoglobal.test', 'Farhan Test', 'Farhan T.', 'sales_exec',             'shared',     'sales',              'a0000000-0000-4000-8000-000000000005', 'Sales Executive',              'KG-0006', 400),
  ('a0000000-0000-4000-8000-000000000007', 'gauri.test@kigantoglobal.test',  'Gauri Test',  'Gauri T.',  'sales_ops',              'shared',     'sales_ops',          'a0000000-0000-4000-8000-000000000005', 'Sales Operations Coordinator', 'KG-0007', 500),
  ('a0000000-0000-4000-8000-000000000008', 'harish.test@kigantoglobal.test', 'Harish Test', 'Harish T.', 'account_manager',        'shared',     'account_management', 'a0000000-0000-4000-8000-000000000005', 'Account Manager',              'KG-0008', 800),
  ('a0000000-0000-4000-8000-000000000009', 'isha.test@kigantoglobal.test',   'Isha Test',   'Isha T.',   'team_lead',              'agency',     'social_media',       'a0000000-0000-4000-8000-000000000003', 'Team Lead, Social Media',      'KG-0009', 1100),
  ('a0000000-0000-4000-8000-000000000010', 'jai.test@kigantoglobal.test',    'Jai Test',    'Jai T.',    'employee',               'agency',     'social_media',       'a0000000-0000-4000-8000-000000000009', 'Social Media Executive',       'KG-0010', 300),
  ('a0000000-0000-4000-8000-000000000011', 'kavya.test@kigantoglobal.test',  'Kavya Test',  'Kavya T.',  'hr',                     'shared',     'hr',                 'a0000000-0000-4000-8000-000000000002', 'HR Manager',                   'KG-0011', 1000),
  ('a0000000-0000-4000-8000-000000000012', 'lokesh.test@kigantoglobal.test', 'Lokesh Test', 'Lokesh T.', 'talent',                 'shared',     'talent',             'a0000000-0000-4000-8000-000000000011', 'Talent Manager',               'KG-0012', 600),
  ('a0000000-0000-4000-8000-000000000013', 'meera.test@kigantoglobal.test',  'Meera Test',  'Meera T.',  'finance',                'shared',     'finance',            'a0000000-0000-4000-8000-000000000002', 'Finance Manager',              'KG-0013', 1200),
  ('a0000000-0000-4000-8000-000000000014', 'nikhil.test@kigantoglobal.test', 'Nikhil Test', 'Nikhil T.', 'portal_admin',           'shared',     null,                 'a0000000-0000-4000-8000-000000000002', 'Portal Admin (IT)',            'KG-0014', 700)
) as v(id, work_email, full_name, display_name, role, unit_code, dept_code, manager_id, designation, employee_code, joined_days_ago)
join public.business_units u on u.code = v.unit_code
left join public.departments d on d.code = v.dept_code
join public.role_profiles rp on rp.role = v.role::public.app_role
cross join (select (now() at time zone 'Asia/Kolkata')::date as d0) a
on conflict (id) do nothing;

-- This company has used the panel for long: every day since a person was added counts (work.panel_opened_on). Without it
-- the panel counts as opened when the first Employee signs in.
update public.settings set value = '"2020-01-01"' where key = 'panel_opened_on' and value = '""';

-- Unit head and department leads (only where a seeded person holds the post).
update public.business_units set head_person_id = 'a0000000-0000-4000-8000-000000000003'
where code = 'agency' and head_person_id is null;

update public.departments d set lead_person_id = v.person_id::uuid
from (values
  ('management',   'a0000000-0000-4000-8000-000000000001'),
  ('sales',        'a0000000-0000-4000-8000-000000000005'),
  ('social_media', 'a0000000-0000-4000-8000-000000000009'),
  ('hr',           'a0000000-0000-4000-8000-000000000011'),
  ('talent',       'a0000000-0000-4000-8000-000000000012'),
  ('finance',      'a0000000-0000-4000-8000-000000000013')
) as v(dept_code, person_id)
where d.code = v.dept_code and d.lead_person_id is null;

-- Two grants of an Operations Head from before the role gave all four units (Q-35): such rows go on working.
insert into public.access_grants (id, person_id, scope_type, scope_id, reason, granted_by)
select v.id::uuid, 'a0000000-0000-4000-8000-000000000004', 'unit', u.id, v.reason,
       'a0000000-0000-4000-8000-000000000002'
from (values
  ('f0000000-0000-4000-8000-000000000001', 'studio', 'Delivery oversight for Studio (seed)'),
  ('f0000000-0000-4000-8000-000000000002', 'tech',   'Delivery oversight for Tech (seed)')
) as v(id, unit_code, reason)
join public.business_units u on u.code = v.unit_code
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------------------------
-- Brands: 5 client brands and 1 internal brand. Amber and red carry a reason. Every account_manager_id
-- names the Account Manager (P1-T04b guard_account_manager): placeholder-fitness and demo-internal-lab
-- moved from the Head of Sales and the DMH, who stay on them as brand members with role reviewer.
-- sector_id is left null: the sector list is not seeded yet (to be confirmed).
-- ---------------------------------------------------------------------------------------------
insert into public.brands (
  id, slug, name, legal_name, kind, status, health, health_reason, health_updated_at,
  industry, city, website, account_manager_id, client_since, review_cadence_months,
  next_review_on, notes
)
select v.id::uuid, v.slug, v.name, v.legal_name, v.kind::public.brand_kind,
       v.status::public.brand_status, v.health::public.health, v.health_reason,
       ((a.d0 + v.health_days) + time '11:00') at time zone 'Asia/Kolkata',
       v.industry, v.city, v.website, v.am_id::uuid,
       a.d0 + v.since_days, 3, a.d0 + v.review_days, v.notes
from (values
  ('b0000000-0000-4000-8000-000000000001', 'demo-foods',          'Demo Foods',          'Demo Foods Private Limited (fictional)',      'client',   'active',     'green', null,                                                          -3,  'Packaged snacks D2C',   'Pune',      'https://demo-foods.example',          'a0000000-0000-4000-8000-000000000008', -420, 20,  'Fictional seed brand. Monthly social and performance retainer.'),
  ('b0000000-0000-4000-8000-000000000002', 'test-threads',        'Test Threads',        'Test Threads LLP (fictional)',                'client',   'active',     'amber', 'Two content approvals have waited more than a week (fictional)', -10, 'Apparel D2C',           'Bengaluru', 'https://test-threads.example',        'a0000000-0000-4000-8000-000000000008', -250, 35,  'Fictional seed brand. Health call is stale on purpose (over 8 days).'),
  ('b0000000-0000-4000-8000-000000000003', 'sample-skincare',     'Sample Skincare',     'Sample Skincare Private Limited (fictional)', 'client',   'onboarding', 'green', null,                                                          -1,  'Skincare D2C',          'Mumbai',    'https://sample-skincare.example',     'a0000000-0000-4000-8000-000000000008', -10,  80,  'Fictional seed brand. Onboarding in progress.'),
  ('b0000000-0000-4000-8000-000000000004', 'mock-motors',         'Mock Motors',         'Mock Motors Private Limited (fictional)',     'client',   'active',     'red',   'Return on ad spend below target for three weeks (fictional)', -2,  'Two-wheeler dealership', 'Chennai',   'https://mock-motors.example',         'a0000000-0000-4000-8000-000000000008', -180, 10,  'Fictional seed brand. Performance ads focus.'),
  ('b0000000-0000-4000-8000-000000000005', 'placeholder-fitness', 'Placeholder Fitness', 'Placeholder Fitness LLP (fictional)',         'client',   'paused',     'amber', 'Services paused for one month at the client''s request (fictional)', -6, 'Gyms and fitness',   'Hyderabad', 'https://placeholder-fitness.example', 'a0000000-0000-4000-8000-000000000008', -300, 45,  'Fictional seed brand. Paused; the Head of Sales follows it as reviewer.'),
  ('b0000000-0000-4000-8000-000000000006', 'demo-internal-lab',   'Demo Internal Lab',   null,                                          'internal', 'active',     'green', null,                                                          -4,  'Internal brand',        'Pune',      null,                                  'a0000000-0000-4000-8000-000000000008', -500, 60,  'Fictional internal brand: tracked like a client, left out of revenue.')
) as v(id, slug, name, legal_name, kind, status, health, health_reason, health_days, industry, city, website, am_id, since_days, review_days, notes)
cross join (select (now() at time zone 'Asia/Kolkata')::date as d0) a
on conflict (id) do nothing;

-- Brand members: the AM of b1 to b4, the Head of Sales (b5) and the DMH (b6) as reviewers, the social
-- media Team Lead and Employee where they work.
insert into public.brand_members (id, brand_id, person_id, role_on_brand, department_id, from_date)
select v.id::uuid, v.brand_id::uuid, v.person_id::uuid, v.role_on_brand::public.member_role, d.id,
       b.client_since
from (values
  ('e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000008', 'account_manager', 'account_management'),
  ('e0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000008', 'account_manager', 'account_management'),
  ('e0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000008', 'account_manager', 'account_management'),
  ('e0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000008', 'account_manager', 'account_management'),
  ('e0000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000005', 'reviewer',        'account_management'),
  ('e0000000-0000-4000-8000-000000000006', 'b0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000003', 'reviewer',        null),
  ('e0000000-0000-4000-8000-000000000007', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'team_lead',       'social_media'),
  ('e0000000-0000-4000-8000-000000000008', 'b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000009', 'team_lead',       'social_media'),
  ('e0000000-0000-4000-8000-000000000009', 'b0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000009', 'team_lead',       'social_media'),
  ('e0000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000009', 'team_lead',       'social_media'),
  ('e0000000-0000-4000-8000-000000000011', 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'executor',        'social_media'),
  ('e0000000-0000-4000-8000-000000000012', 'b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000010', 'executor',        'social_media'),
  ('e0000000-0000-4000-8000-000000000013', 'b0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000010', 'executor',        'social_media')
) as v(id, brand_id, person_id, role_on_brand, dept_code)
join public.brands b on b.id = v.brand_id::uuid
left join public.departments d on d.code = v.dept_code
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------------------------
-- Opportunities: 8, one in each of lead, contacted, c1, c2, growth_plan, proposal, lost, nurture.
-- Owner = Sales executive except growth_plan (Head of Sales); AM from c1 onwards.
-- Values in paise: 50,00,000 paise = ₹50,000 a month.
-- ---------------------------------------------------------------------------------------------
insert into public.opportunities (
  id, code, company_name, contact_name, contact_email, source, source_detail, city,
  services_interested, owner_id, owner_assigned_at, account_manager_id, stage, stage_entered_at,
  qualification, expected_monthly_value, expected_term_months, next_action, next_action_due_on,
  follow_up_on, first_contacted_at, lost_at_stage, lost_reason, competitor_context, nurture_until
)
select v.id::uuid, v.code, v.company_name, v.contact_name, v.contact_email,
       v.source::public.lead_source, v.source_detail, v.city, v.services, v.owner_id::uuid,
       case when v.owner_id is null then null
            else ((a.d0 + coalesce(v.contacted_days, v.entered_days)) + time '10:00') at time zone 'Asia/Kolkata' end,
       v.am_id::uuid, v.stage::public.opp_stage,
       ((a.d0 + v.entered_days) + time '15:00') at time zone 'Asia/Kolkata',
       v.qualification::public.qualification, v.monthly_value, v.term_months, v.next_action,
       a.d0 + v.next_action_days, a.d0 + v.follow_up_days,
       case when v.contacted_days is null then null
            else ((a.d0 + v.contacted_days) + time '13:30') at time zone 'Asia/Kolkata' end,
       v.lost_at_stage::public.opp_stage, v.lost_reason, v.competitor_context,
       a.d0 + v.nurture_days
from (values
  ('c0000000-0000-4000-8000-000000000001', 'OPP-0001', 'Trial Tea Company',   'Riya Sample',  'riya.sample@trial-tea.test',       'website',    'Website contact form',            'Kolkata',   array['social_media']::text[],                              null,                                   null,                                   'lead',        -1,  'unqualified', 5000000,  6,  'Assign an owner',                  0,    0,    null, null,       null,                                                        null,                      null),
  ('c0000000-0000-4000-8000-000000000002', 'OPP-0002', 'Example Electronics', 'Kabir Sample', 'kabir.sample@example-elec.test',   'meta_ads',   'Lead form, festive campaign',     'Delhi',     array['performance_marketing']::text[],                     'a0000000-0000-4000-8000-000000000006', null,                                   'contacted',   -6,  'qualified',   8000000,  6,  'Book the C1 call',                 1,    1,    -6,   null,       null,                                                        null,                      null),
  ('c0000000-0000-4000-8000-000000000003', 'OPP-0003', 'Fixture Furniture',   'Neha Sample',  'neha.sample@fixture-furniture.test','referral',   'Referred by a fictional partner', 'Jaipur',    array['performance_marketing', 'social_media']::text[],     'a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000008', 'c1',          -4,  'qualified',   9000000,  6,  'Complete the C1 discovery form',   0,    2,    -9,   null,       null,                                                        null,                      null),
  ('c0000000-0000-4000-8000-000000000004', 'OPP-0004', 'Stub Apparel',        'Arjun Sample', 'arjun.sample@stub-apparel.test',   'google_ads', 'Search campaign, brand terms',    'Surat',     array['seo_ai_search']::text[],                             'a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000008', 'c2',          -9,  'qualified',   6000000,  12, 'Hold the C2 call',                 2,    2,    -16,  null,       null,                                                        null,                      null),
  ('c0000000-0000-4000-8000-000000000005', 'OPP-0005', 'Mockup Jewels',       'Tara Sample',  'tara.sample@mockup-jewels.test',   'outbound',   'Outbound list, jewellery D2C',    'Mumbai',    array['performance_marketing', 'creative_design']::text[], 'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000008', 'growth_plan', -5,  'qualified',   12000000, 12, 'Present the growth plan',          1,    1,    -21,  null,       null,                                                        null,                      null),
  ('c0000000-0000-4000-8000-000000000006', 'OPP-0006', 'Sandbox Organics',    'Vikram Sample','vikram.sample@sandbox-organics.test','event',     'Fictional D2C summit',            'Ahmedabad', array['social_media', 'influencer_pr']::text[],             'a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000008', 'proposal',    -12, 'qualified',   15000000, 12, 'Follow up on the sent proposal',   0,    0,    -35,  null,       null,                                                        null,                      null),
  ('c0000000-0000-4000-8000-000000000007', 'OPP-0007', 'Dummy Dental Care',   'Pooja Sample', 'pooja.sample@dummy-dental.test',   'partner',    'Fictional agency partner',        'Kochi',     array['seo_ai_search', 'social_media']::text[],             'a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000008', 'lost',        -20, 'qualified',   7000000,  6,  null,                               null, null, -48,  'proposal', 'Budget moved to the next financial year (fictional)',       'Chose an in-house team',  null),
  ('c0000000-0000-4000-8000-000000000008', 'OPP-0008', 'Pretend Pets',        'Rohan Sample', 'rohan.sample@pretend-pets.test',   'import',     'Old lead sheet import',           'Chandigarh',array['web_development']::text[],                           'a0000000-0000-4000-8000-000000000006', null,                                   'nurture',     -30, 'qualified',   4000000,  3,  'Check in after their store launch', 60,   60,   -40,  null,       null,                                                        null,                      90)
) as v(id, code, company_name, contact_name, contact_email, source, source_detail, city, services,
       owner_id, am_id, stage, entered_days, qualification, monthly_value, term_months, next_action,
       next_action_days, follow_up_days, contacted_days, lost_at_stage, lost_reason,
       competitor_context, nurture_days)
cross join (select (now() at time zone 'Asia/Kolkata')::date as d0) a
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------------------------
-- Tasks: 40 (KG-1001..KG-1040) across 13 assignees, 6 brands plus internal work, all 11
-- statuses, and due dates from 25 days ago to 10 days ahead (some overdue, some due today).
-- Day offsets are from d0; event times are 11:00 and due times 18:30, Asia/Kolkata.
-- Status timestamps follow docs/02 F8: acknowledged -> started -> submitted -> reviewed ->
-- approved -> closed. blocked has a reason and who can unblock; cancelled has a reason.
-- unit_id is the department's unit. first_pass is set only once a task is approved.
-- The Founder reads tasks only (docs/04 §3; P1-T14 round 2c, D13), so no task is assigned to or
-- reviewed by the Founder: KG-1038 and KG-1039 were filed by the Founder for the Business Head
-- (KG-1038 with the Business Head as its reviewer).
-- ---------------------------------------------------------------------------------------------
insert into public.tasks (
  id, key, title, brand_id, unit_id, department_id, assigned_by, assignee_id, reviewer_id,
  priority, effort, status, due_at, acknowledged_at, started_at, submitted_at, reviewed_at,
  approved_at, closed_at, first_pass, deliverable_url, blocked_reason, blocked_needed_from,
  cancelled_reason, source
)
select ('d0000000-0000-4000-8000-' || lpad(v.n::text, 12, '0'))::uuid,
       'KG-' || (1000 + v.n),
       v.title, v.brand_id::uuid, d.unit_id, d.id, v.by_id::uuid, v.assignee_id::uuid,
       v.reviewer_id::uuid, v.priority::public.priority, v.effort::public.effort,
       v.status::public.task_status,
       ((a.d0 + v.due) + time '18:30') at time zone 'Asia/Kolkata',
       ((a.d0 + v.ack) + time '11:00') at time zone 'Asia/Kolkata',
       ((a.d0 + v.started) + time '11:00') at time zone 'Asia/Kolkata',
       ((a.d0 + v.submitted) + time '11:00') at time zone 'Asia/Kolkata',
       ((a.d0 + v.reviewed) + time '11:00') at time zone 'Asia/Kolkata',
       ((a.d0 + v.approved) + time '11:00') at time zone 'Asia/Kolkata',
       ((a.d0 + v.closed) + time '11:00') at time zone 'Asia/Kolkata',
       v.first_pass, v.deliverable_url, v.blocked_reason, v.blocked_from::uuid, v.cancelled_reason,
       v.source::public.task_source
from (values
  -- Employee (Jai Test), social media, assigned and reviewed by the Team Lead
  (1,  'Draft the January content calendar for Demo Foods',            'b0000000-0000-4000-8000-000000000001', 'social_media',       'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'high',   'm',  'in_progress',       2,   -3,   -2,   null, null, null, null, null::boolean, null,                                         null,                                                          null,                                   null,                                           'manual'),
  (2,  'Design three carousel posts for the new snack range',          'b0000000-0000-4000-8000-000000000001', 'social_media',       'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'normal', 's',  'submitted',         1,   -4,   -3,   -1,   null, null, null, null,          'https://drive.example/demo-foods/carousels',  null,                                                          null,                                   null,                                           'manual'),
  (3,  'Schedule this week''s reels for Test Threads',                 'b0000000-0000-4000-8000-000000000002', 'social_media',       'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'normal', 's',  'under_review',      0,   -3,   -2,   -1,   null, null, null, null,          'https://drive.example/test-threads/reels',    null,                                                          null,                                   null,                                           'recurring'),
  (4,  'Clear the comment reply backlog on Test Threads',              'b0000000-0000-4000-8000-000000000002', 'social_media',       'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'normal', 'xs', 'in_progress',       -2,  -5,   -4,   null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'manual'),
  (5,  'Write captions for the festive campaign',                      'b0000000-0000-4000-8000-000000000002', 'social_media',       'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'high',   's',  'changes_requested', 1,   -6,   -5,   -3,   -2,   null, null, null,          'https://drive.example/test-threads/captions', null,                                                          null,                                   null,                                           'manual'),
  (6,  'Monthly social media report for Demo Foods',                   'b0000000-0000-4000-8000-000000000001', 'social_media',       'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'normal', 'm',  'closed',            -10, -15,  -14,  -12,  -11,  -11,  -10,  true,          'https://drive.example/demo-foods/report',     null,                                                          null,                                   null,                                           'recurring'),
  (7,  'Refresh the Instagram highlights for Demo Internal Lab',       'b0000000-0000-4000-8000-000000000006', 'social_media',       'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'low',    'xs', 'assigned',          5,   null, null, null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'manual'),
  (8,  'Shoot brief for the product flat-lays',                        'b0000000-0000-4000-8000-000000000001', 'social_media',       'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000009', 'normal', 's',  'blocked',           -1,  -6,   -5,   null, null, null, null, null,          null,                                         'Waiting for product samples from the client (fictional)',     'a0000000-0000-4000-8000-000000000008', null,                                           'manual'),
  -- Team Lead (Isha Test), social media, assigned and reviewed by the Digital Marketing Head
  (9,  'Review December content plans across brands',                  null,                                   'social_media',       'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000003', 'high',   'm',  'in_progress',       0,   -2,   -1,   null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'manual'),
  (10, 'Approve the Mock Motors reel scripts',                         'b0000000-0000-4000-8000-000000000004', 'social_media',       'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000003', 'urgent', 's',  'assigned',          -1,  null, null, null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'remark'),
  (11, 'Set up the content QC checklist for Sample Skincare',          'b0000000-0000-4000-8000-000000000003', 'social_media',       'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000003', 'normal', 's',  'acknowledged',      3,   -1,   null, null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'manual'),
  (12, 'Quarterly social media audit for Demo Foods',                  'b0000000-0000-4000-8000-000000000001', 'social_media',       'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000003', 'normal', 'l',  'closed',            -20, -30,  -29,  -22,  -21,  -21,  -20,  false,         'https://drive.example/demo-foods/audit',      null,                                                          null,                                   null,                                           'manual'),
  (13, 'Plan Demo Internal Lab content for January',                   'b0000000-0000-4000-8000-000000000006', 'social_media',       'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000003', 'normal', 'xs', 'draft',             7,   null, null, null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'manual'),
  -- Account Manager (Harish Test), assigned by the Head of Sales, reviewed by the Business Head where named
  -- (P1-T04b: docs/04 §3 gives the Head of Sales no task write, so it is never a task reviewer)
  (14, 'Collect onboarding assets from Sample Skincare',               'b0000000-0000-4000-8000-000000000003', 'account_management', 'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000008', null,                                   'urgent', 'm',  'in_progress',       1,   -8,   -7,   null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'manual'),
  (15, 'Weekly health update for Test Threads',                        'b0000000-0000-4000-8000-000000000002', 'account_management', 'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000008', null,                                   'normal', 'xs', 'acknowledged',      0,   -1,   null, null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'recurring'),
  (16, 'Prepare the account review deck for Demo Foods',               'b0000000-0000-4000-8000-000000000001', 'account_management', 'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000002', 'high',   'm',  'acknowledged',      6,   -1,   null, null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'manual'),
  (17, 'Escalation call with Mock Motors on return on ad spend',       'b0000000-0000-4000-8000-000000000004', 'account_management', 'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000008', null,                                   'urgent', 's',  'in_progress',       -1,  -3,   -2,   null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'alert'),
  (18, 'Send the revised SOW to Test Threads',                         'b0000000-0000-4000-8000-000000000002', 'account_management', 'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000002', 'high',   's',  'approved',          -3,  -9,   -8,   -5,   -4,   -4,   null, true,          'https://drive.example/test-threads/sow-v2',   null,                                                          null,                                   null,                                           'manual'),
  -- Sales executive (Farhan Test), assigned by the Head of Sales, reviewed by the Business Head
  (19, 'Book the C1 call with Example Electronics',                    null,                                   'sales',              'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000002', 'high',   'xs', 'in_progress',       1,   -5,   -5,   null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'manual'),
  (20, 'Complete the C1 discovery notes for Fixture Furniture',        null,                                   'sales',              'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000002', 'normal', 's',  'submitted',         -1,  -4,   -4,   -2,   null, null, null, null,          'https://drive.example/sales/fixture-c1',      null,                                                          null,                                   null,                                           'manual'),
  (21, 'Follow up on the Sandbox Organics proposal',                   null,                                   'sales',              'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000002', 'high',   'xs', 'assigned',          0,   null, null, null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'manual'),
  (22, 'Log the lost reason for Dummy Dental Care',                     null,                                   'sales',              'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000002', 'low',    'xs', 'closed',            -18, -20,  -19,  -19,  -18,  -18,  -18,  true,          'https://drive.example/sales/dummy-dental',    null,                                                          null,                                   null,                                           'manual'),
  -- Sales Ops (Gauri Test), assigned by the Head of Sales, reviewed by the Business Head where named
  (23, 'Route the new website lead from Trial Tea Company',            null,                                   'sales_ops',          'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000007', null,                                   'urgent', 'xs', 'assigned',          0,   null, null, null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'manual'),
  (24, 'Merge duplicate leads from the CRM import',                    null,                                   'sales_ops',          'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-000000000002', 'normal', 's',  'submitted',         2,   -2,   -2,   -1,   null, null, null, null,          'https://drive.example/sales-ops/dedupe',      null,                                                          null,                                   null,                                           'manual'),
  (25, 'Clean up lead sources for last month',                         null,                                   'sales_ops',          'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-000000000002', 'low',    's',  'closed',            -25, -28,  -27,  -26,  -25,  -25,  -25,  true,          'https://drive.example/sales-ops/sources',     null,                                                          null,                                   null,                                           'recurring'),
  -- Digital Marketing Head (Chitra Test), assigned and reviewed by the Business Head
  (26, 'Set daily ad spend caps for Mock Motors',                      'b0000000-0000-4000-8000-000000000004', 'performance_ads',    'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'urgent', 's',  'in_progress',       0,   -2,   -1,   null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'manual'),
  (27, 'Review Agency department scorecards for the month',            null,                                   'performance_ads',    'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'high',   'm',  'under_review',      -1,  -6,   -5,   -2,   null, null, null, null,          'https://drive.example/agency/scorecards',     null,                                                          null,                                   null,                                           'manual'),
  (28, 'Approve the influencer shortlist for Test Threads',            'b0000000-0000-4000-8000-000000000002', 'influencer',         'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'normal', 's',  'acknowledged',      4,   -1,   null, null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'manual'),
  -- Head of Sales (Esha Test), assigned and reviewed by the Business Head
  (29, 'Prepare pricing for the Sandbox Organics proposal',            null,                                   'sales',              'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000002', 'high',   's',  'approved',          -2,  -6,   -5,   -3,   -2,   -2,   null, true,          'https://drive.example/sales/sandbox-pricing', null,                                                          null,                                   null,                                           'manual'),
  (30, 'Confirm the pause terms with Placeholder Fitness',             'b0000000-0000-4000-8000-000000000005', 'account_management', 'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000002', 'normal', 's',  'closed',            -6,  -8,   -7,   -6,   -6,   -6,   -6,   true,          'https://drive.example/placeholder/pause',     null,                                                          null,                                   null,                                           'manual'),
  -- HR (Kavya Test), assigned and reviewed by the Business Head
  (31, 'Collect joining documents from new joiners',                   null,                                   'hr',                 'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000002', 'high',   's',  'blocked',           -2,  -7,   -6,   null, null, null, null, null,          null,                                         'Waiting for a joiner to send the documents (fictional)',      'a0000000-0000-4000-8000-000000000010', null,                                           'manual'),
  (32, 'Publish the holiday calendar for next year',                   null,                                   'hr',                 'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000002', 'normal', 's',  'closed',            -5,  -12,  -10,  -7,   -6,   -6,   -5,   true,          'https://drive.example/hr/holidays',           null,                                                          null,                                   null,                                           'manual'),
  -- Talent (Lokesh Test), assigned and reviewed by HR
  (33, 'Shortlist candidates for the social media executive role',     null,                                   'talent',             'a0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000012', 'a0000000-0000-4000-8000-000000000011', 'normal', 'm',  'changes_requested', 4,   -3,   -2,   -2,   -1,   null, null, null,          'https://drive.example/talent/shortlist',      null,                                                          null,                                   null,                                           'manual'),
  (34, 'Schedule interviews for the performance ads role',             null,                                   'talent',             'a0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000012', 'a0000000-0000-4000-8000-000000000011', 'normal', 's',  'cancelled',         2,   -4,   null, null, null, null, null, null,          null,                                         null,                                                          null,                                   'Requisition put on hold (fictional)',          'manual'),
  -- Finance (Meera Test), assigned and reviewed by the Business Head
  (35, 'Send this month''s tax invoices',                              null,                                   'finance',            'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000013', 'a0000000-0000-4000-8000-000000000002', 'high',   'm',  'in_progress',       1,   -2,   -1,   null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'recurring'),
  (36, 'Reconcile payments for Demo Foods',                            'b0000000-0000-4000-8000-000000000001', 'finance',            'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000013', 'a0000000-0000-4000-8000-000000000002', 'normal', 's',  'under_review',      -1,  -5,   -4,   -2,   null, null, null, null,          'https://drive.example/finance/demo-foods',    null,                                                          null,                                   null,                                           'manual'),
  -- Operations Head (Dev Test), Business Head (Bharat Test; KG-1038 and KG-1039 filed by the Founder), Portal Admin (Nikhil Test)
  (37, 'Review the Studio delivery board',                             null,                                   'studio',             'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000002', 'normal', 's',  'blocked',           1,   -3,   -2,   null, null, null, null, null,          null,                                         'Waiting for Agency capacity numbers from the team lead (fictional)', 'a0000000-0000-4000-8000-000000000009', null,                                    'manual'),
  (38, 'Prepare the quarterly business review',                        null,                                   'management',         'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'normal', 'xl', 'draft',             10,  null, null, null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'manual'),
  (39, 'Decide the hiring plan for next quarter',                      null,                                   'management',         'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', null,                                   'high',   's',  'assigned',          5,   null, null, null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'decision'),
  (40, 'Check integration connection status before go-live',           null,                                   'management',         'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000014', 'a0000000-0000-4000-8000-000000000002', 'normal', 's',  'assigned',          3,   null, null, null, null, null, null, null,          null,                                         null,                                                          null,                                   null,                                           'manual')
) as v(n, title, brand_id, dept_code, by_id, assignee_id, reviewer_id, priority, effort, status,
       due, ack, started, submitted, reviewed, approved, closed, first_pass, deliverable_url,
       blocked_reason, blocked_from, cancelled_reason, source)
join public.departments d on d.code = v.dept_code
cross join (select (now() at time zone 'Asia/Kolkata')::date as d0) a
on conflict (id) do nothing;

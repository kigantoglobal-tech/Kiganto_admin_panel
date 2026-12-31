-- P2-T11: who may add and change a row, for every table of docs/04 §3, all 14 roles and two who cover.
--
-- Each line of the table m is one statement, run as each of the 14 seeded people, and as an employee who
-- covers for the Founder (CF) and one who covers for the Business Head (CB) in everything, and undone. "top" says whether
-- the Business Head and the Founder may (both, none); "others" are the others that may. The others were
-- written by running this file on the database before 20261227000000_35_full_rights.sql: only the two gained.
-- Since 20261228020000_49_operations_head_assigns.sql the Operations Head writes brand_members too; that was the only line it changed.
-- "May" means that a row was written; a refusal by a policy, a grant, a guard or a definer check is not told apart
-- here (tests/rls and tests/triggers do that). Fictional rows only (G-13), in a rolled-back transaction.
begin;

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.b(n int) returns uuid language sql immutable as $$ select ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.o(n int) returns uuid language sql immutable as $$ select ('c0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.f(n int) returns uuid language sql immutable as $$ select ('71100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.unit(c text) returns uuid language sql stable as $$ select id from public.business_units where code = c $$;
create function pg_temp.svc(c text) returns uuid language sql stable as $$ select id from public.services where code = c $$;
create function pg_temp.quarter(back int) returns text language sql stable as $$ select to_char((now() at time zone 'Asia/Kolkata') - make_interval(months => 3 * back), 'YYYY-"Q"Q') $$;
create function pg_temp.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- ---- one record of each kind, on demo-foods (Account Manager Harish), and AI or Tech work with its own people ----
update public.people set employment_status = 'active' where id::text like 'a0000000%';
insert into public.contracts (id, brand_id, number, pricing_model, status, start_on, monthly_fee)
values (pg_temp.f(1), pg_temp.b(1), 'T211-K1', 'retainer', 'active', pg_temp.today() - 60, 6000000);
insert into public.contract_services (id, contract_id, service_id, monthly_fee, start_on)
values (pg_temp.f(2), pg_temp.f(1), pg_temp.svc('social_media'), 6000000, pg_temp.today() - 60);
insert into public.sows (id, brand_id, contract_id, version, status) values (pg_temp.f(3), pg_temp.b(1), pg_temp.f(1), 1, 'draft');
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, owner_department_id)
values (pg_temp.f(4), pg_temp.f(3), pg_temp.svc('social_media'), 'posts', 10, pg_temp.dept('social_media'));
insert into public.monthly_deliverables (id, brand_id, sow_item_id, month, planned_qty)
values (pg_temp.f(5), pg_temp.b(1), pg_temp.f(4), date_trunc('month', pg_temp.today())::date, 10)
on conflict (sow_item_id, month) do update set id = excluded.id;
insert into public.proposals (id, opportunity_id, version, value) values (pg_temp.f(6), pg_temp.o(6), 1, 12000000);
insert into public.proposal_follow_ups (id, proposal_id, channel, outcome) values (pg_temp.f(7), pg_temp.f(6), 'email', 'waiting');
insert into public.growth_plans (id, opportunity_id, version) values (pg_temp.f(8), pg_temp.o(5), 1);
insert into public.calls (id, brand_id, kind, scheduled_at, owner_id) values (pg_temp.f(9), pg_temp.b(1), 'account_review', now(), pg_temp.p(8));
insert into public.onboarding_items (id, brand_id, item_code, label) values (pg_temp.f(10), pg_temp.b(1), 't211_goals', 'Goals agreed');
insert into public.invoices (id, brand_id, contract_id, kind, number, amount, status) values (pg_temp.f(11), pg_temp.b(1), pg_temp.f(1), 'tax_invoice', 'T211-I1', 6000000, 'not_sent');
insert into public.payments (id, invoice_id, amount, received_on, method) values (pg_temp.f(12), pg_temp.f(11), 1000000, pg_temp.today() - 1, 'upi');
insert into public.brand_contacts (id, brand_id, name) values (pg_temp.f(13), pg_temp.b(1), 'T211 contact');
insert into public.brand_links (id, brand_id, kind, url) values (pg_temp.f(14), pg_temp.b(1), 'website', 'https://t211.test');
insert into public.platform_access (id, brand_id, platform) values (pg_temp.f(15), pg_temp.b(1), 'meta_business');
insert into public.service_pitches (id, brand_id, department_id, pitched_by) values (pg_temp.f(215), pg_temp.b(1), pg_temp.dept('tech'), pg_temp.p(8));
insert into public.client_issues (id, brand_id, raised_on, summary) values (pg_temp.f(16), pg_temp.b(1), now() - interval '1 hour', 'T211 issue');
insert into public.social_accounts (id, brand_id, platform, handle) values (pg_temp.f(20), pg_temp.b(1), 'instagram', '@t211');
insert into public.content_items (id, brand_id, format, title, planned_publish_at, owner_id)
select pg_temp.f(21), pg_temp.b(1), (enum_range(null::public.content_format))[1], 'T211 post', now() + interval '5 days', pg_temp.p(10);
-- One waits for QC, one is with the client.
insert into public.content_items (id, brand_id, social_account_id, format, title, caption, planned_publish_at, owner_id, status, qc_passed_by, qc_passed_at)
select pg_temp.f(121), pg_temp.b(1), pg_temp.f(20), 'post'::public.content_format, 'T211 for QC', 'Words', now() + interval '5 days', pg_temp.p(10), 'internal_review'::public.content_status, null, null
union all
select pg_temp.f(122), pg_temp.b(1), pg_temp.f(20), 'post', 'T211 with the client', 'Words', now() + interval '5 days', pg_temp.p(10), 'client_review', pg_temp.p(9), now();
insert into public.ad_accounts (id, brand_id, platform, external_id) values (pg_temp.f(22), pg_temp.b(1), 'meta', '2110000001');
insert into public.ad_campaigns (id, ad_account_id, external_id, name) values (pg_temp.f(23), pg_temp.f(22), 'c_t211', 'T211 campaign');
insert into public.ad_creatives (id, ad_account_id, external_ad_id) values (pg_temp.f(24), pg_temp.f(22), 'ad_t211');
insert into public.tracking_checks (id, ad_account_id, checked_on, checked_by, pixel_ok) values (pg_temp.f(25), pg_temp.f(22), pg_temp.today(), pg_temp.p(9), true);
insert into public.ad_change_log (id, ad_account_id, change, reason, changed_by) values (pg_temp.f(26), pg_temp.f(22), 'budget', 'test', pg_temp.p(9));
insert into public.seo_sites (id, brand_id, domain) values (pg_temp.f(27), pg_temp.b(1), 't211.test');
insert into public.seo_keywords (id, site_id, keyword) values (pg_temp.f(28), pg_temp.f(27), 't211 word');
insert into public.seo_issues (id, site_id, title) values (pg_temp.f(29), pg_temp.f(27), 'T211 seo issue');
insert into public.influencer_campaigns (id, brand_id, name) values (pg_temp.f(30), pg_temp.b(1), 'T211 creators');
insert into public.creators (id, name, handle, platform, sector_id) values (pg_temp.f(31), 'T211 creator', '@t211c', 'instagram', (select id from public.sectors order by code limit 1)),
  (pg_temp.f(131), 'T211 other', '@t211d', 'instagram', (select id from public.sectors order by code limit 1));
insert into public.campaign_creators (id, campaign_id, creator_id) values (pg_temp.f(32), pg_temp.f(30), pg_temp.f(31));
insert into public.creator_outreach (id, creator_id, by_id) values (pg_temp.f(33), pg_temp.f(31), pg_temp.p(9));
insert into public.studio_items (id, brand_id, type, title, owner_id, due_on)
select pg_temp.f(34), pg_temp.b(1), (enum_range(null::public.studio_type))[1], 'T211 shoot', pg_temp.p(10), pg_temp.today() + 5;
insert into public.competitors (id, brand_id, name) values (pg_temp.f(35), pg_temp.b(1), 'T211 rival');
insert into public.competitor_snapshots (id, competitor_id, captured_on) values (pg_temp.f(36), pg_temp.f(35), pg_temp.today() - 14);
insert into public.budget_plans (id, brand_id, month, total, splits) values (pg_temp.f(37), pg_temp.b(1), date_trunc('month', pg_temp.today())::date, 100, '[{"channel":"Meta","share_pct":100,"reason":"test"}]');
insert into public.recommendations (id, brand_id, text) values (pg_temp.f(38), pg_temp.b(1), 'T211 advice');
insert into public.client_reports (id, brand_id, kind, period_start, period_end, due_at)
values (pg_temp.f(39), pg_temp.b(1), 'monthly', date_trunc('month', pg_temp.today())::date - 200, date_trunc('month', pg_temp.today())::date - 170, now() + interval '1 day');
insert into public.client_reports (id, brand_id, kind, period_start, period_end, due_at, status, data, data_at, summary)
values (pg_temp.f(139), pg_temp.b(1), 'monthly', date_trunc('month', pg_temp.today())::date - 300, date_trunc('month', pg_temp.today())::date - 270, now() + interval '1 day', 'draft', '{}', now(), 'T211 summary');
insert into public.projects (id, code, unit_id, department_id, name, kind, owner_id, status)
select pg_temp.f(40), 'T211-P1', pg_temp.unit('tech'), pg_temp.dept('tech'), 'T211 project', (enum_range(null::public.project_kind))[1], pg_temp.p(10), 'build';
insert into public.project_members (id, project_id, person_id) values (pg_temp.f(41), pg_temp.f(40), pg_temp.p(9));
insert into public.milestones (id, project_id, name, due_on, status) values (pg_temp.f(42), pg_temp.f(40), 'T211 milestone', pg_temp.today() + 9, 'planned');
insert into public.releases (id, project_id, version, released_at) values (pg_temp.f(43), pg_temp.f(40), '0.1', now() - interval '1 day');
insert into public.incidents (id, project_id, severity, started_at) values (pg_temp.f(44), pg_temp.f(40), 'low', now() - interval '1 day');
insert into public.evaluations (id, project_id, metric, value) values (pg_temp.f(45), pg_temp.f(40), 'accuracy', 0.9);
insert into public.defects (id, project_id, title, severity, reported_on) values (pg_temp.f(46), pg_temp.f(40), 'T211 defect', 'low', pg_temp.today());
insert into public.blockers (id, brand_id, raised_by, owner_id, impact) values (pg_temp.f(47), pg_temp.b(1), pg_temp.p(10), pg_temp.p(9), 'T211 blocker');
insert into public.handoffs (id, from_department_id, to_department_id, brand_id, requested_by, due_on, status)
values (pg_temp.f(48), pg_temp.dept('social_media'), pg_temp.dept('studio'), pg_temp.b(1), pg_temp.p(10), pg_temp.today() + 3, 'requested');
insert into public.department_summaries (id, department_id, week_start)
values (pg_temp.f(49), pg_temp.dept('social_media'), date_trunc('week', pg_temp.today())::date - 14);
insert into public.task_templates (id, name, department_id, items) values (pg_temp.f(50), 'T211 template', pg_temp.dept('social_media'), '[]');
insert into public.qc_templates (id, name, applies_to, active, items) values (pg_temp.f(51), 'T211 QC', 'content_item', false, '[{"code": "spelling", "question": "Is it spelt right?", "required": true}]');
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, rule_owner_id, department_id, brand_id, severity, title, detail, link_path, first_seen_at, last_seen_at)
values (pg_temp.f(53), 'task_overdue', 't211:1', 'brand', pg_temp.b(1), pg_temp.p(9), pg_temp.p(9), pg_temp.dept('social_media'), pg_temp.b(1), 'medium', 'T211 alert', 'Detail', '/', now(), now());
insert into public.decisions (id, title, decider_id, owner_id, required_by) values (pg_temp.f(52), 'T211 decision', pg_temp.p(2), pg_temp.p(9), pg_temp.today() + 3);
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, joined_on, employment_status)
values (pg_temp.f(60), 't211.one@kigantoglobal.test', 'T211 One', 'employee', pg_temp.unit('agency'), pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.today() - 400, 'active');
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, joined_on, employment_status)
select pg_temp.f(x.n), 't211.' || x.d || '@kigantoglobal.test', 'T211 ' || x.d, 'employee', pg_temp.unit(x.u), pg_temp.dept(x.d), pg_temp.p(9), pg_temp.today() - 400, 'active'
from (values (183, 'tech', 'tech'), (184, 'agency', 'social_media')) x (n, u, d);
insert into public.brand_members (id, brand_id, person_id, role_on_brand, department_id, from_date)
values (pg_temp.f(182), pg_temp.b(1), pg_temp.f(184), 'executor', pg_temp.dept('social_media'), pg_temp.today() - 30);
insert into public.people_private (person_id, documents_complete) values (pg_temp.f(60), true) on conflict (person_id) do nothing;
insert into public.people_costs (id, person_id, monthly_cost, effective_from) values (pg_temp.f(61), pg_temp.f(60), 100, pg_temp.today() - 60);
insert into public.leave_requests (id, person_id, from_date, to_date, kind) values (pg_temp.f(62), pg_temp.f(60), pg_temp.today() + 20, pg_temp.today() + 24, 'earned');
insert into public.hr_requests (id, person_id, summary) values (pg_temp.f(63), pg_temp.f(60), 'T211 request');
insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on, score, strengths, status) values
  (pg_temp.f(64), pg_temp.f(60), pg_temp.quarter(1), pg_temp.p(9), pg_temp.today() + 30, 3, 'T211 good', 'draft'),
  (pg_temp.f(164), pg_temp.f(60), pg_temp.quarter(2), pg_temp.p(9), pg_temp.today() + 30, 3, 'T211 good', 'submitted');
insert into public.holidays (id, day, name) values (pg_temp.f(65), pg_temp.today() + 200, 'T211 day');
insert into public.employee_onboarding_items (id, person_id, item, category, owner_id) values (pg_temp.f(66), pg_temp.f(60), 'T211 item', 'hr', pg_temp.p(11));
insert into public.policy_acknowledgements (id, person_id, policy, assigned_on) values (pg_temp.f(67), pg_temp.f(60), 'T211 policy', pg_temp.today());
insert into public.joiner_setups (id, work_email, full_name) values (pg_temp.f(68), 't211.join@kigantoglobal.com', 'T211 Joiner');
insert into public.requisitions (id, department_id, role_title, requested_by, status) values (pg_temp.f(69), pg_temp.dept('social_media'), 'T211 role', pg_temp.p(9), 'approved'),
  (pg_temp.f(169), pg_temp.dept('social_media'), 'T211 draft', pg_temp.p(9), 'draft');
insert into public.candidates (id, requisition_id, name, stage) values (pg_temp.f(70), pg_temp.f(69), 'T211 candidate', 'sourced'), (pg_temp.f(170), pg_temp.f(69), 'T211 second', 'interview');
insert into public.kpi_targets (id, kpi_code, scope_type, scope_id, period_type, target_value, effective_from)
select pg_temp.f(71), code, 'department', pg_temp.dept('social_media'), cadence, 90, pg_temp.today() from public.kpi_definitions order by code limit 1;
insert into public.integration_connections (id, provider, account_ref) values (pg_temp.f(72), 'google_ads', '1234567890') on conflict do nothing;
insert into public.setup_requests (id, person_id, kind, scope_id, approver_id, role_on_brand) values (pg_temp.f(73), pg_temp.f(60), 'brand_member', pg_temp.b(1), pg_temp.p(8), 'executor');
insert into public.work_sheets (id, person_id, setup_by) values (pg_temp.f(74), pg_temp.f(60), 'none') on conflict do nothing;
insert into public.daily_updates (id, person_id, work_date) values (pg_temp.f(75), pg_temp.f(60), pg_temp.today() - 1);
insert into public.kpi_measurements (id, kpi_code, subject_type, subject_id, period_start, period_end)
select pg_temp.f(76), code, 'department', pg_temp.dept('social_media'), pg_temp.today() - 30, pg_temp.today() - 1 from public.kpi_definitions order by code limit 1;

-- A client from before the panel: its contract and its signed scope came from a file (P5).
insert into public.contracts (id, brand_id, number, pricing_model, status, start_on, imported_on)
values (pg_temp.f(201), pg_temp.b(2), 'T211-K2', 'retainer', 'active', pg_temp.today() - 400, pg_temp.today());
insert into public.contract_services (contract_id, service_id) values (pg_temp.f(201), pg_temp.svc('social_media'));
insert into public.sows (id, brand_id, contract_id, version, status, start_on, signed_on, imported_on)
values (pg_temp.f(203), pg_temp.b(2), pg_temp.f(201), 9000, 'signed', pg_temp.today() - 400, pg_temp.today() - 410, pg_temp.today());
insert into public.sow_items (sow_id, service_id, deliverable, quantity_per_month) values (pg_temp.f(203), pg_temp.svc('social_media'), 'T211 posts', 10);

create temp table m (k serial primary key, label text not null, q text not null, top text not null, others text not null) on commit drop;
insert into m (label, q, top, others) values
--MATRIX
 ('brands add', 'insert into public.brands (name, account_manager_id) values (''T211 brand'', ''a0000000-0000-4000-8000-000000000008'')', 'both', 'SH'),
 ('brands change', 'update public.brands set notes = ''x'' where id = ''b0000000-0000-4000-8000-000000000001''', 'both', 'SH AM'),
 ('brand_members add', 'insert into public.brand_members (brand_id, person_id, role_on_brand, department_id) values (''b0000000-0000-4000-8000-000000000001'', ''71100000-0000-4000-8000-000000000060'', ''executor'', (select id from public.departments where code = ''social_media''))', 'both', 'DMH OH SH AM TL'),
 ('brand_members change the role on the brand', 'update public.brand_members set role_on_brand = ''reviewer'' where id = ''71100000-0000-4000-8000-000000000182''', 'both', 'DMH OH SH AM TL'),
 ('brand_members change the last day', 'update public.brand_members set to_date = (now() at time zone ''Asia/Kolkata'')::date where id = ''71100000-0000-4000-8000-000000000182''', 'both', 'DMH OH SH AM TL'),
 ('brand_members add someone to a brand without a service of their unit', 'insert into public.brand_members (brand_id, person_id, role_on_brand, department_id) select ''b0000000-0000-4000-8000-000000000001'', p.id, ''executor'', p.department_id from public.people p where p.id = ''71100000-0000-4000-8000-000000000183''', 'both', 'SH AM'),
 ('brand_contacts add', 'insert into public.brand_contacts (brand_id, name) values (''b0000000-0000-4000-8000-000000000001'', ''T211 b'')', 'both', 'SH AM'),
 ('brand_contacts change', 'update public.brand_contacts set name = ''x'' where id = ''71100000-0000-4000-8000-000000000013''', 'both', 'SH AM'),
 ('brand_links add', 'insert into public.brand_links (brand_id, kind, url) values (''b0000000-0000-4000-8000-000000000001'', ''website'', ''https://x.test'')', 'both', 'SH AM'),
 ('brand_links change', 'update public.brand_links set url = ''https://y.test'' where id = ''71100000-0000-4000-8000-000000000014''', 'both', 'SH AM'),
 ('service_pitches add', 'insert into public.service_pitches (brand_id, department_id, pitched_by) values (''b0000000-0000-4000-8000-000000000001'', (select id from public.departments where code = ''seo''), public.current_person_id())', 'both', 'SH AM'),
 ('service_pitches change', 'update public.service_pitches set outcome = ''accepted'' where id = ''71100000-0000-4000-8000-000000000215''', 'both', 'AM'),
 ('platform_access add', 'insert into public.platform_access (brand_id, platform) values (''b0000000-0000-4000-8000-000000000001'', ''google_ads'')', 'both', 'SH AM'),
 ('platform_access change', 'update public.platform_access set status = ''request_sent'' where id = ''71100000-0000-4000-8000-000000000015''', 'both', 'SH AM'),
 ('client_issues add', 'insert into public.client_issues (brand_id, raised_on, summary) values (''b0000000-0000-4000-8000-000000000001'', now() - interval ''1 hour'', ''T211 b'')', 'both', 'SH AM'),
 ('client_issues change', 'update public.client_issues set summary = ''x'' where id = ''71100000-0000-4000-8000-000000000016''', 'both', 'SH AM'),
 ('onboarding_items change', 'update public.onboarding_items set status = ''done'' where id = ''71100000-0000-4000-8000-000000000010''', 'both', 'SH AM'),
 ('opportunities add', 'insert into public.opportunities (company_name, source) values (''T211 Pvt Ltd'', ''referral'')', 'both', 'SH SO'),
 ('opportunities change', 'update public.opportunities set company_name = ''x'' where id = ''c0000000-0000-4000-8000-000000000006''', 'both', 'SH SE SO AM'),
 ('opportunities change the owner', 'update public.opportunities set owner_id = ''a0000000-0000-4000-8000-000000000006'' where id = ''c0000000-0000-4000-8000-000000000001''', 'both', 'SH SO'),
 ('opportunities change the Account Manager', 'update public.opportunities set account_manager_id = ''a0000000-0000-4000-8000-000000000008'' where id = ''c0000000-0000-4000-8000-000000000001''', 'both', 'SH'),
 ('calls add', 'insert into public.calls (opportunity_id, kind, scheduled_at, owner_id) values (''c0000000-0000-4000-8000-000000000006'', ''sales_call'', now() + interval ''1 day'', ''a0000000-0000-4000-8000-000000000006'')', 'both', 'SH SE SO AM'),
 ('calls change', 'update public.calls set scheduled_at = now() where id = ''71100000-0000-4000-8000-000000000009''', 'both', 'SH AM'),
 ('growth_plans add', 'insert into public.growth_plans (opportunity_id) values (''c0000000-0000-4000-8000-000000000005'')', 'both', 'SH SO AM'),
 ('growth_plans change', 'update public.growth_plans set status = ''presented'' where id = ''71100000-0000-4000-8000-000000000008''', 'both', 'SH SO AM'),
 ('proposals add', 'insert into public.proposals (opportunity_id, value) values (''c0000000-0000-4000-8000-000000000006'', 100)', 'both', 'SH SE AM'),
 ('proposals change', 'update public.proposals set value = 13000000 where id = ''71100000-0000-4000-8000-000000000006''', 'both', 'SH SE AM'),
 ('proposal_follow_ups add', 'insert into public.proposal_follow_ups (proposal_id, channel, outcome) values (''71100000-0000-4000-8000-000000000006'', ''email'', ''x'')', 'both', 'SH SE SO AM'),
 ('contracts add', 'insert into public.contracts (brand_id, pricing_model, start_on) values (''b0000000-0000-4000-8000-000000000001'', ''retainer'', (now() at time zone ''Asia/Kolkata'')::date)', 'both', 'SH FI'),
 ('contracts change', 'update public.contracts set monthly_fee = 6100000 where id = ''71100000-0000-4000-8000-000000000001''', 'both', 'SH'),
 ('contracts change the GST rate', 'update public.contracts set gst_rate = 12 where id = ''71100000-0000-4000-8000-000000000001''', 'both', 'FI'),
 ('contracts pause one', 'select 1 from public.move_contract(''71100000-0000-4000-8000-000000000001'', ''pause'', (now() at time zone ''Asia/Kolkata'')::date, ''T211 reason'', (select updated_at from public.contracts where id = ''71100000-0000-4000-8000-000000000001''))', 'both', 'SH'),
 ('contracts end one', 'select 1 from public.move_contract(''71100000-0000-4000-8000-000000000001'', ''end'', (now() at time zone ''Asia/Kolkata'')::date + 30, ''T211 reason'', (select updated_at from public.contracts where id = ''71100000-0000-4000-8000-000000000001''))', 'both', 'SH'),
 ('contracts change the status by hand', 'update public.contracts set status = ''ended'' where id = ''71100000-0000-4000-8000-000000000001''', 'none', ''),
 ('contract_services add', 'insert into public.contract_services (contract_id, service_id) values (''71100000-0000-4000-8000-000000000001'', (select id from public.services where code = ''photography''))', 'both', 'SH FI'),
 ('contract_services change', 'update public.contract_services set monthly_fee = 100 where id = ''71100000-0000-4000-8000-000000000002''', 'both', 'SH FI'),
 ('sows add', 'insert into public.sows (brand_id, contract_id) values (''b0000000-0000-4000-8000-000000000001'', ''71100000-0000-4000-8000-000000000001'')', 'both', 'AM'),
 ('sows change', 'update public.sows set file_url = ''https://x.test/sow'' where id = ''71100000-0000-4000-8000-000000000003''', 'both', 'AM'),
 ('sow_items add', 'insert into public.sow_items (sow_id, service_id, deliverable, owner_department_id) values (''71100000-0000-4000-8000-000000000003'', (select id from public.services where code = ''social_media''), ''reels'', (select id from public.departments where code = ''social_media''))', 'both', 'AM TL'),
 ('sow_items change', 'update public.sow_items set quantity_per_month = 11 where id = ''71100000-0000-4000-8000-000000000004''', 'both', 'AM TL'),
 ('monthly_deliverables change', 'update public.monthly_deliverables set note = ''x'' where id = ''71100000-0000-4000-8000-000000000005''', 'both', 'TL'),
 ('monthly_deliverables change the counted number', 'update public.monthly_deliverables set delivered_qty = 9 where id = ''71100000-0000-4000-8000-000000000005''', 'none', ''),
 ('invoices add', 'insert into public.invoices (brand_id, contract_id, kind, amount) values (''b0000000-0000-4000-8000-000000000001'', ''71100000-0000-4000-8000-000000000001'', ''pro_forma'', 100)', 'both', 'FI'),
 ('invoices change the amount', 'update public.invoices set amount = 7000000 where id = ''71100000-0000-4000-8000-000000000011''', 'both', 'FI'),
 ('invoices change to sent', 'update public.invoices set status = ''sent'' where id = ''71100000-0000-4000-8000-000000000011''', 'both', 'FI'),
 ('invoices change to void', 'update public.invoices set status = ''void'' where id = ''71100000-0000-4000-8000-000000000011''', 'both', 'FI'),
 ('invoices change the synced id', 'update public.invoices set external_id = ''x'' where id = ''71100000-0000-4000-8000-000000000011''', 'none', ''),
 ('payments add', 'insert into public.payments (invoice_id, amount, received_on, method) values (''71100000-0000-4000-8000-000000000011'', 100, (now() at time zone ''Asia/Kolkata'')::date, ''upi'')', 'both', 'FI'),
 ('payments change to cancelled', 'update public.payments set cancel_reason = ''entered twice'' where id = ''71100000-0000-4000-8000-000000000012''', 'both', 'FI'),
 -- SH since Q-50 (31 Dec 2026): gives tasks to anybody, and changes the ones they gave (the first of this client they read is KG-1016, which is one).
 ('tasks add', 'insert into public.tasks (title, department_id, brand_id, assigned_by, assignee_id, due_at) values (''T211 task'', (select id from public.departments where code = ''social_media''), ''b0000000-0000-4000-8000-000000000001'', %me%, ''a0000000-0000-4000-8000-000000000010'', now() + interval ''2 days'')', 'both', 'DMH OH SH AM TL EM'),
 ('tasks change', 'update public.tasks set title = ''x'' where id = (select id from public.tasks where brand_id = ''b0000000-0000-4000-8000-000000000001'' and status not in (''approved'',''closed'',''cancelled'') order by key limit 1)', 'both', 'DMH OH SH AM TL EM FI'),
 ('projects add', 'insert into public.projects (name, kind, unit_id, department_id, owner_id) values (''T211 b'', (enum_range(null::public.project_kind))[1], (select id from public.business_units where code = ''agency''), (select id from public.departments where code = ''social_media''), ''a0000000-0000-4000-8000-000000000009'')', 'both', 'DMH OH TL'),
 ('projects change', 'update public.projects set name = ''x'' where id = ''71100000-0000-4000-8000-000000000040''', 'both', 'OH'),
 ('project_members add', 'insert into public.project_members (project_id, person_id) values (''71100000-0000-4000-8000-000000000040'', ''a0000000-0000-4000-8000-000000000008'')', 'both', 'OH'),
 ('project_members change', 'update public.project_members set project_id = ''71100000-0000-4000-8000-000000000040'' where id = ''71100000-0000-4000-8000-000000000041''', 'both', 'OH'),
 ('milestones add', 'insert into public.milestones (project_id, name, due_on) values (''71100000-0000-4000-8000-000000000040'', ''T211 b'', (now() at time zone ''Asia/Kolkata'')::date)', 'both', 'OH'),
 ('milestones change', 'update public.milestones set name = ''x'' where id = ''71100000-0000-4000-8000-000000000042''', 'both', 'OH'),
 ('releases add', 'insert into public.releases (project_id, version, released_at) values (''71100000-0000-4000-8000-000000000040'', ''0.2'', now())', 'both', 'OH TL EM'),
 ('releases change', 'update public.releases set version = ''0.3'' where id = ''71100000-0000-4000-8000-000000000043''', 'both', 'OH TL EM'),
 ('incidents add', 'insert into public.incidents (project_id, severity, started_at) values (''71100000-0000-4000-8000-000000000040'', ''low'', now())', 'both', 'OH TL EM'),
 ('incidents change', 'update public.incidents set severity = ''medium'' where id = ''71100000-0000-4000-8000-000000000044''', 'both', 'OH'),
 ('evaluations add', 'insert into public.evaluations (project_id, metric, value) values (''71100000-0000-4000-8000-000000000040'', ''recall'', 0.5)', 'both', 'OH TL EM'),
 ('evaluations change', 'update public.evaluations set metric = ''x'' where id = ''71100000-0000-4000-8000-000000000045''', 'both', 'OH'),
 ('defects add', 'insert into public.defects (project_id, title, severity, reported_on) values (''71100000-0000-4000-8000-000000000040'', ''T211 b'', ''low'', (now() at time zone ''Asia/Kolkata'')::date)', 'both', 'OH TL EM'),
 ('defects change', 'update public.defects set severity = ''medium'' where id = ''71100000-0000-4000-8000-000000000046''', 'both', 'OH'),
 ('blockers add', 'insert into public.blockers (brand_id, raised_by, owner_id, impact) values (''b0000000-0000-4000-8000-000000000001'', %me%, ''a0000000-0000-4000-8000-000000000009'', ''T211 b'')', 'both', 'DMH TL EM'),
 ('blockers change', 'update public.blockers set impact = ''x'' where id = ''71100000-0000-4000-8000-000000000047''', 'both', 'DMH TL EM'),
 ('handoffs add', 'insert into public.handoffs (from_department_id, to_department_id, brand_id, requested_by, due_on) values ((select id from public.departments where code = ''social_media''), (select id from public.departments where code = ''studio''), ''b0000000-0000-4000-8000-000000000001'', %me%, (now() at time zone ''Asia/Kolkata'')::date + 3)', 'both', 'DMH OH TL EM'),
 ('handoffs change', 'update public.handoffs set due_on = due_on + 1 where id = ''71100000-0000-4000-8000-000000000048''', 'both', 'DMH OH TL EM'),
 ('handoffs change to accepted', 'update public.handoffs set status = ''accepted'' where id = ''71100000-0000-4000-8000-000000000048''', 'both', 'OH'),
 ('department_summaries add', 'insert into public.department_summaries (department_id, week_start) values ((select id from public.departments where code = ''social_media''), date_trunc(''week'', (now() at time zone ''Asia/Kolkata'')::date)::date - 21)', 'both', 'TL'),
 ('department_summaries change', 'update public.department_summaries set submitted_at = now(), submitted_by = %me% where id = ''71100000-0000-4000-8000-000000000049''', 'both', 'TL'),
 ('task_templates add', 'insert into public.task_templates (name, department_id, items) values (''T211 b'', (select id from public.departments where code = ''social_media''), ''[]'')', 'both', 'TL'),
 ('task_templates change', 'update public.task_templates set name = ''x'' where id = ''71100000-0000-4000-8000-000000000050''', 'both', 'TL'),
 ('decisions add', 'insert into public.decisions (title, decider_id, owner_id, required_by) values (''T211 b'', ''a0000000-0000-4000-8000-000000000002'', %me%, (now() at time zone ''Asia/Kolkata'')::date)', 'both', 'DMH OH SH AM TL'),
 ('decisions change', 'update public.decisions set status = ''decided'', decision = ''yes'' where id = ''71100000-0000-4000-8000-000000000052''', 'both', ''),
 ('social_accounts add', 'insert into public.social_accounts (brand_id, platform, handle) values (''b0000000-0000-4000-8000-000000000001'', ''facebook'', ''@t211b'')', 'both', 'DMH TL'),
 ('social_accounts change', 'update public.social_accounts set handle = ''@x'' where id = ''71100000-0000-4000-8000-000000000020''', 'both', 'DMH TL'),
 ('social_accounts change the synced id', 'update public.social_accounts set external_id = ''x'' where id = ''71100000-0000-4000-8000-000000000020''', 'none', ''),
 ('content_items add', 'insert into public.content_items (brand_id, format, title, planned_publish_at, owner_id) values (''b0000000-0000-4000-8000-000000000001'', (enum_range(null::public.content_format))[1], ''T211 b'', now() + interval ''6 days'', %me%)', 'both', 'DMH TL EM'),
 ('content_items change', 'update public.content_items set title = ''x'' where id = ''71100000-0000-4000-8000-000000000021''', 'both', 'DMH TL EM'),
 ('content_items change the owner', 'update public.content_items set owner_id = ''a0000000-0000-4000-8000-000000000009'' where id = ''71100000-0000-4000-8000-000000000021''', 'both', 'TL'),
 ('content_items change the client answer by hand', 'update public.content_items set client_approved_at = now() where id = ''71100000-0000-4000-8000-000000000021''', 'none', ''),
 ('reviews add sending a post back', 'insert into public.reviews (record_type, record_id, reviewer_id, decision, note) values (''content_item'', ''71100000-0000-4000-8000-000000000121'', %me%, ''changes_requested'', ''x'')', 'both', 'DMH TL'),
 ('reviews add of the client''s answer to a post', 'insert into public.reviews (record_type, record_id, reviewer_id, decision, content_version) values (''content_item'', ''71100000-0000-4000-8000-000000000122'', %me%, ''approved'', (select content_version from public.content_items where id = ''71100000-0000-4000-8000-000000000122''))', 'both', 'AM'),
 ('content_items change QC to passed', 'update public.content_items c set qc_passed_by = %me%, qc_checklist = (select jsonb_build_object(''version'', c.content_version, ''template_id'', t.id, ''questions'', jsonb_object_agg(i ->> ''code'', i ->> ''question''), ''answers'', jsonb_object_agg(i ->> ''code'', ''yes'')) from public.qc_templates t cross join jsonb_array_elements(t.items) i where t.applies_to = ''content_item'' and t.active group by t.id) where c.id = ''71100000-0000-4000-8000-000000000121''', 'both', 'TL'),
 ('content_items change QC by hand', 'update public.content_items set qc_checklist = ''{}'' where id = ''71100000-0000-4000-8000-000000000121''', 'none', ''),
 ('content_items change the synced reach', 'update public.content_items set reach = 5 where id = ''71100000-0000-4000-8000-000000000021''', 'none', ''),
 ('qc_templates add', 'insert into public.qc_templates (name, applies_to, active, items) values (''T211 b'', ''content_item'', false, ''[{"code": "logo", "question": "Is the logo right?", "required": true}]'')', 'both', 'TL'),
 ('qc_templates change', 'update public.qc_templates set name = ''x'' where id = ''71100000-0000-4000-8000-000000000051''', 'both', 'TL'),
 ('qc_templates take into use', 'select 1 where public.use_qc_template(''71100000-0000-4000-8000-000000000051'')', 'both', 'TL'),
 ('ad_accounts add', 'insert into public.ad_accounts (brand_id, platform, external_id) values (''b0000000-0000-4000-8000-000000000001'', ''google'', ''2110000002'')', 'both', 'DMH TL EM'),
 ('ad_accounts change', 'update public.ad_accounts set external_id = ''2110000009'' where id = ''71100000-0000-4000-8000-000000000022''', 'both', 'DMH TL EM'),
 ('ad_accounts change the daily cap', 'update public.ad_accounts set daily_cap = 100000 where id = ''71100000-0000-4000-8000-000000000022''', 'both', 'DMH TL'),
 ('ad_accounts change the sync time', 'update public.ad_accounts set last_synced_at = now() where id = ''71100000-0000-4000-8000-000000000022''', 'none', ''),
 ('ad_accounts archive', 'select 1 from public.set_ad_account_archived(''71100000-0000-4000-8000-000000000022'', true)', 'both', 'DMH TL'),
 ('ad_campaigns change', 'update public.ad_campaigns set planned_launch_on = (now() at time zone ''Asia/Kolkata'')::date where id = ''71100000-0000-4000-8000-000000000023''', 'both', 'DMH TL EM'),
 ('ad_campaigns change the priority', 'update public.ad_campaigns set priority = true where id = ''71100000-0000-4000-8000-000000000023''', 'both', 'TL'),
 ('ad_campaigns change the synced status', 'update public.ad_campaigns set status = ''PAUSED'' where id = ''71100000-0000-4000-8000-000000000023''', 'none', ''),
 ('ad_change_log add', 'insert into public.ad_change_log (ad_account_id, change, reason, changed_by) values (''71100000-0000-4000-8000-000000000022'', ''x'', ''y'', %me%)', 'both', 'DMH TL EM'),
 ('tracking_checks add', 'insert into public.tracking_checks (ad_account_id, checked_on, checked_by, pixel_ok) values (''71100000-0000-4000-8000-000000000022'', (now() at time zone ''Asia/Kolkata'')::date - 1, %me%, true)', 'both', 'DMH TL EM'),
 ('ad_metrics_daily add', 'insert into public.ad_metrics_daily (ad_account_id, date) values (''71100000-0000-4000-8000-000000000022'', (now() at time zone ''Asia/Kolkata'')::date)', 'none', ''),
 ('seo_sites add', 'insert into public.seo_sites (brand_id, domain) values (''b0000000-0000-4000-8000-000000000001'', ''t211b.test'')', 'both', 'DMH TL'),
 ('seo_sites change', 'update public.seo_sites set domain = ''x.test'' where id = ''71100000-0000-4000-8000-000000000027''', 'both', 'DMH TL'),
 ('seo_keywords add', 'insert into public.seo_keywords (site_id, keyword) values (''71100000-0000-4000-8000-000000000027'', ''t211 b'')', 'both', 'DMH TL EM'),
 ('seo_keywords change', 'update public.seo_keywords set target_position = 3 where id = ''71100000-0000-4000-8000-000000000028''', 'both', 'DMH TL'),
 ('seo_issues add', 'insert into public.seo_issues (site_id, title) values (''71100000-0000-4000-8000-000000000027'', ''T211 b'')', 'both', 'DMH TL EM'),
 ('seo_issues change', 'update public.seo_issues set severity = ''high'' where id = ''71100000-0000-4000-8000-000000000029''', 'both', 'DMH TL'),
 ('seo_metrics_daily add', 'insert into public.seo_metrics_daily (site_id, date) values (''71100000-0000-4000-8000-000000000027'', (now() at time zone ''Asia/Kolkata'')::date)', 'none', ''),
 ('influencer_campaigns add', 'insert into public.influencer_campaigns (brand_id, name) values (''b0000000-0000-4000-8000-000000000001'', ''T211 b'')', 'both', 'DMH TL EM'),
 ('influencer_campaigns change', 'update public.influencer_campaigns set name = ''x'' where id = ''71100000-0000-4000-8000-000000000030''', 'both', 'DMH TL EM'),
 ('creators add', 'insert into public.creators (name, handle, platform, sector_id) values (''T211 b'', ''@t211e'', ''instagram'', (select id from public.sectors order by code limit 1))', 'both', 'DMH'),
 ('creators change', 'update public.creators set internal_score = 4 where id = ''71100000-0000-4000-8000-000000000031''', 'both', 'DMH'),
 ('campaign_creators add', 'insert into public.campaign_creators (campaign_id, creator_id) values (''71100000-0000-4000-8000-000000000030'', ''71100000-0000-4000-8000-000000000131'')', 'both', 'DMH'),
 ('campaign_creators change', 'update public.campaign_creators set status = ''submitted'' where id = ''71100000-0000-4000-8000-000000000032''', 'both', 'DMH TL EM'),
 ('campaign_creators change the fee', 'update public.campaign_creators set fee = 100 where id = ''71100000-0000-4000-8000-000000000032''', 'both', 'TL'),
 ('creator_outreach add', 'insert into public.creator_outreach (creator_id, by_id) values (''71100000-0000-4000-8000-000000000031'', %me%)', 'both', 'DMH'),
 ('creator_outreach change', 'update public.creator_outreach set outcome = ''x'' where id = ''71100000-0000-4000-8000-000000000033''', 'both', 'DMH'),
 ('studio_items add', 'insert into public.studio_items (brand_id, type, title, owner_id, due_on) values (''b0000000-0000-4000-8000-000000000001'', (enum_range(null::public.studio_type))[1], ''T211 b'', %me%, (now() at time zone ''Asia/Kolkata'')::date + 5)', 'both', 'DMH TL EM'),
 ('studio_items change', 'update public.studio_items set due_on = due_on + 1 where id = ''71100000-0000-4000-8000-000000000034''', 'both', 'DMH TL'),
 ('studio_categories add', 'insert into public.studio_categories (code, name) values (''t211'', ''T211'')', 'both', ''),
 ('studio_categories change', 'update public.studio_categories set name = name || '' x'' where id = (select id from public.studio_categories order by code limit 1)', 'both', ''),
 ('competitors add', 'insert into public.competitors (brand_id, name) values (''b0000000-0000-4000-8000-000000000001'', ''T211 b'')', 'both', 'DMH AM TL'),
 ('competitors change', 'update public.competitors set name = ''x'' where id = ''71100000-0000-4000-8000-000000000035''', 'both', 'DMH AM TL'),
 ('competitor_snapshots add', 'insert into public.competitor_snapshots (competitor_id, captured_on) values (''71100000-0000-4000-8000-000000000035'', (now() at time zone ''Asia/Kolkata'')::date)', 'both', 'DMH AM TL EM'),
 ('competitor_snapshots change', 'update public.competitor_snapshots set differentiators = ''x'' where id = ''71100000-0000-4000-8000-000000000036''', 'both', 'DMH AM TL EM'),
 ('budget_plans add', 'insert into public.budget_plans (brand_id, month, total, splits) values (''b0000000-0000-4000-8000-000000000001'', date_trunc(''month'', (now() at time zone ''Asia/Kolkata'')::date + 62)::date, 100, ''[{"channel":"Meta","share_pct":100,"reason":"test"}]'')', 'both', 'DMH AM TL'),
 ('budget_plans change', 'update public.budget_plans set total = 200 where id = ''71100000-0000-4000-8000-000000000037''', 'both', 'DMH AM TL'),
 ('recommendations add', 'insert into public.recommendations (brand_id, text) values (''b0000000-0000-4000-8000-000000000001'', ''T211 b'')', 'both', 'DMH AM TL'),
 ('recommendations change', 'update public.recommendations set text = ''x'' where id = ''71100000-0000-4000-8000-000000000038''', 'both', 'DMH AM TL'),
 ('client_reports change the summary', 'update public.client_reports set summary = ''x'' where id = ''71100000-0000-4000-8000-000000000039''', 'both', 'DMH AM TL'),
 ('client_reports change anything else', 'update public.client_reports set due_at = now() where id = ''71100000-0000-4000-8000-000000000039''', 'none', ''),
 ('client_reports approve', 'select 1 from public.approve_client_report(''71100000-0000-4000-8000-000000000139'', (select data_at from public.client_reports where id = ''71100000-0000-4000-8000-000000000139''), ''T211 summary'')', 'both', 'DMH AM'),
 ('client_reports send', 'select 1 where public.can_send_client_report(''b0000000-0000-4000-8000-000000000001'')', 'both', 'DMH AM'),
 ('client_report_deliveries add', 'insert into public.client_report_deliveries (report_id) values (''71100000-0000-4000-8000-000000000039'')', 'none', ''),
 ('daily_updates add one of their own', 'insert into public.daily_updates (person_id, work_date) values (%me%, (now() at time zone ''Asia/Kolkata'')::date)', 'both', 'DMH OH SH SE SO AM TL EM HR TA FI CF CB'),
 ('daily_updates add someone else''s', 'insert into public.daily_updates (person_id, work_date) values (''71100000-0000-4000-8000-000000000060'', (now() at time zone ''Asia/Kolkata'')::date)', 'none', ''),
 ('daily_updates change someone else''s', 'update public.daily_updates set completed = ''x'' where id = ''71100000-0000-4000-8000-000000000075''', 'none', ''),
 ('people add', 'insert into public.people (work_email, full_name, role, unit_id, department_id, manager_id) values (''t211.b@kigantoglobal.test'', ''T211 B'', ''employee'', (select id from public.business_units where code = ''agency''), (select id from public.departments where code = ''social_media''), ''a0000000-0000-4000-8000-000000000009'')', 'both', 'HR'),
 ('people change', 'update public.people set full_name = ''x'' where id = ''71100000-0000-4000-8000-000000000060''', 'both', 'HR'),
 ('people change the role, to Founder', 'update public.people set role = ''founder'' where id = ''71100000-0000-4000-8000-000000000060''', 'none', ''),
 ('people change the Founder', 'update public.people set designation = ''x'' where id = ''a0000000-0000-4000-8000-000000000001''', 'none', ''),
 ('people change oneself', 'update public.people set designation = ''x'' where id = %me%', 'none', ''),
 ('people_private add', 'insert into public.people_private (person_id) values (''a0000000-0000-4000-8000-000000000009'')', 'none', 'HR'),
 ('people_private change', 'update public.people_private set emergency_contact = ''x'' where person_id = ''71100000-0000-4000-8000-000000000060''', 'none', 'HR'),
 ('people_costs add', 'insert into public.people_costs (person_id, monthly_cost, effective_from) values (''71100000-0000-4000-8000-000000000060'', 200, (now() at time zone ''Asia/Kolkata'')::date)', 'both', 'HR FI'),
 ('people_costs change', 'update public.people_costs set monthly_cost = 300 where id = ''71100000-0000-4000-8000-000000000061''', 'both', 'HR FI'),
 ('holidays add', 'insert into public.holidays (day, name) values ((now() at time zone ''Asia/Kolkata'')::date + 201, ''T211 b'')', 'both', 'HR'),
 ('holidays change', 'update public.holidays set name = ''x'' where id = ''71100000-0000-4000-8000-000000000065''', 'both', 'HR'),
 ('holidays take one off the list', 'select 1 from public.remove_holiday(''71100000-0000-4000-8000-000000000065'', (select updated_at from public.holidays where id = ''71100000-0000-4000-8000-000000000065''))', 'both', 'HR'),
 ('holidays change the removal by hand', 'update public.holidays set removed_at = now() where id = ''71100000-0000-4000-8000-000000000065''', 'none', ''),
 ('leave_requests add one of their own', 'insert into public.leave_requests (person_id, from_date, to_date, kind) values (%me%, (now() at time zone ''Asia/Kolkata'')::date + 30, (now() at time zone ''Asia/Kolkata'')::date + 34, ''earned'')', 'both', 'DMH OH SH SE SO AM TL EM HR TA FI PA CF CB'),
 ('leave_requests add someone else''s', 'insert into public.leave_requests (person_id, from_date, to_date, kind) values (''71100000-0000-4000-8000-000000000060'', (now() at time zone ''Asia/Kolkata'')::date + 40, (now() at time zone ''Asia/Kolkata'')::date + 44, ''earned'')', 'both', 'HR'),
 ('leave_requests change to approved', 'update public.leave_requests set status = ''approved'' where id = ''71100000-0000-4000-8000-000000000062''', 'both', 'DMH TL HR'),
 ('hr_requests change to resolved', 'update public.hr_requests set status = ''resolved'' where id = ''71100000-0000-4000-8000-000000000063''', 'both', 'HR'),
 ('performance_reviews add', 'insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on) values (''71100000-0000-4000-8000-000000000060'', to_char(now() at time zone ''Asia/Kolkata'', ''YYYY-"Q"Q''), ''a0000000-0000-4000-8000-000000000009'', (now() at time zone ''Asia/Kolkata'')::date)', 'both', 'HR'),
 ('performance_reviews change', 'update public.performance_reviews set strengths = ''x'' where id = ''71100000-0000-4000-8000-000000000064''', 'both', 'TL HR'),
 ('performance_reviews change to submitted', 'update public.performance_reviews set status = ''submitted'' where id = ''71100000-0000-4000-8000-000000000064''', 'both', 'TL'),
 ('performance_reviews change the KPI snapshot', 'update public.performance_reviews set kpi_snapshot = ''{}'' where id = ''71100000-0000-4000-8000-000000000064''', 'none', ''),
 ('performance_reviews change a shared one', 'update public.performance_reviews set score = 1 where id = ''71100000-0000-4000-8000-000000000164''', 'none', ''),
 ('performance_reviews change a shared one back to draft', 'update public.performance_reviews set status = ''draft'' where id = ''71100000-0000-4000-8000-000000000164''', 'none', ''),
 ('performance_reviews change to cancelled', 'update public.performance_reviews set status = ''cancelled'' where id = ''71100000-0000-4000-8000-000000000064''', 'both', 'HR'),
 ('performance_reviews correct a shared one', 'select 1 from public.correct_performance_review(''71100000-0000-4000-8000-000000000164'', ''T211 wrong'')', 'both', 'TL'),
 ('performance_reviews start for a quarter', 'select 1 from public.start_performance_reviews(to_char(now() at time zone ''Asia/Kolkata'', ''YYYY-"Q"Q''), (now() at time zone ''Asia/Kolkata'')::date + 30, ''71100000-0000-4000-8000-000000000060'')', 'both', 'HR'),
 ('people change the place', 'select 1 from public.change_person_place(''71100000-0000-4000-8000-000000000060'', ''employee'', (select id from public.business_units where code = ''agency''), (select id from public.departments where code = ''social_media''), ''a0000000-0000-4000-8000-000000000003'', jsonb_build_object(''role'', ''employee'', ''unit_id'', (select id from public.business_units where code = ''agency''), ''department_id'', (select id from public.departments where code = ''social_media''), ''manager_id'', ''a0000000-0000-4000-8000-000000000009''))', 'both', 'HR'),
 ('people set the last day', 'select 1 from public.set_person_exit(''71100000-0000-4000-8000-000000000060'', (now() at time zone ''Asia/Kolkata'')::date + 20, false, true, ''{"exit_on": null, "employment_status": "active"}'')', 'both', 'HR'),
 ('access_grants give an Operations Head a department', 'select 1 from public.grant_remit(''a0000000-0000-4000-8000-000000000004'', ''department'', (select id from public.departments where code = ''hr''), ''T211 why'')', 'both', ''),
 ('handover of a person', 'select 1 from public.hand_over(''71100000-0000-4000-8000-000000000060'', jsonb_build_array(jsonb_build_object(''kind'', ''report'', ''id'', ''71100000-0000-4000-8000-000000000060'', ''to'', ''a0000000-0000-4000-8000-000000000009'')), true, ''[]'')', 'both', 'DMH TL HR'),
 ('handovers add', 'insert into public.handovers (person_id, kind) values (''71100000-0000-4000-8000-000000000060'', ''task'')', 'none', ''),
 ('employee_onboarding_items add', 'insert into public.employee_onboarding_items (person_id, item, category) values (''71100000-0000-4000-8000-000000000060'', ''T211 b'', ''hr'')', 'both', 'HR'),
 ('employee_onboarding_items change', 'update public.employee_onboarding_items set done_at = now() where id = ''71100000-0000-4000-8000-000000000066''', 'both', 'HR'),
 ('policy_acknowledgements add', 'insert into public.policy_acknowledgements (person_id, policy, assigned_on) values (''71100000-0000-4000-8000-000000000060'', ''T211 b'', (now() at time zone ''Asia/Kolkata'')::date)', 'both', 'HR'),
 ('policy_acknowledgements change', 'update public.policy_acknowledgements set policy = ''x'' where id = ''71100000-0000-4000-8000-000000000067''', 'both', 'HR'),
 ('policy_acknowledgements change for someone else', 'update public.policy_acknowledgements set acknowledged_at = now() where id = ''71100000-0000-4000-8000-000000000067''', 'none', ''),
 ('joiner_setups add', 'insert into public.joiner_setups (work_email, full_name) values (''t211.c@kigantoglobal.com'', ''T211 C'')', 'both', 'HR'),
 ('joiner_setups change', 'update public.joiner_setups set full_name = ''x'' where id = ''71100000-0000-4000-8000-000000000068''', 'both', 'HR'),
 ('setup_requests add', 'insert into public.setup_requests (person_id, kind, scope_id, approver_id, role_on_brand) values (''71100000-0000-4000-8000-000000000060'', ''project_member'', ''71100000-0000-4000-8000-000000000040'', ''a0000000-0000-4000-8000-000000000010'', null)', 'both', 'HR'),
 ('work_sheets add', 'insert into public.work_sheets (person_id, setup_by) values (''a0000000-0000-4000-8000-000000000009'', ''none'')', 'both', 'HR'),
 ('requisitions add', 'insert into public.requisitions (department_id, role_title, requested_by) values ((select id from public.departments where code = ''social_media''), ''T211 b'', %me%)', 'both', 'TL TA'),
 ('requisitions change', 'update public.requisitions set role_title = ''x'' where id = ''71100000-0000-4000-8000-000000000169''', 'both', 'TL TA'),
 ('candidates add', 'insert into public.candidates (requisition_id, name) values (''71100000-0000-4000-8000-000000000069'', ''T211 b'')', 'both', 'TL TA'),
 ('candidates change', 'update public.candidates set source = ''referral'' where id = ''71100000-0000-4000-8000-000000000070''', 'both', 'TA'),
 ('candidates change the stage by hand', 'update public.candidates set stage = ''screened'' where id = ''71100000-0000-4000-8000-000000000070''', 'none', ''),
 ('candidates move a stage', 'select 1 from public.move_candidate(''71100000-0000-4000-8000-000000000070'', ''sourced'', ''screened'', null, null)', 'both', 'TL TA'),
 ('requisitions approve', 'select 1 from public.decide_requisition(''71100000-0000-4000-8000-000000000169'', (select updated_at from public.requisitions where id = ''71100000-0000-4000-8000-000000000169''), true, null)', 'both', ''),
 ('requisitions open', 'select 1 from public.move_requisition(''71100000-0000-4000-8000-000000000069'', ''approved'', ''open'', null)', 'both', 'TA'),
 ('interviews ask for one', 'select 1 from public.ask_interview(''71100000-0000-4000-8000-000000000170'', (now() at time zone ''Asia/Kolkata'')::date + 2)', 'both', 'TL TA'),
 ('interviews add', 'insert into public.interviews (candidate_id) values (''71100000-0000-4000-8000-000000000170'')', 'none', ''),
 ('candidate_stages add', 'insert into public.candidate_stages (candidate_id) values (''71100000-0000-4000-8000-000000000070'')', 'none', ''),
 ('kpi_targets add', 'insert into public.kpi_targets (kpi_code, scope_type, scope_id, period_type, target_value, effective_from) select code, ''department'', (select id from public.departments where code = ''social_media''), cadence, 80, (now() at time zone ''Asia/Kolkata'')::date + 1 from public.kpi_definitions order by code limit 1', 'both', 'TL'),
 ('kpi_targets change', 'update public.kpi_targets set target_value = 70 where id = ''71100000-0000-4000-8000-000000000071''', 'both', 'TL'),
 ('kpi_measurements change', 'update public.kpi_measurements set actual_value = 1 where id = ''71100000-0000-4000-8000-000000000076''', 'none', ''),
 ('kpi_targets add for the company', 'select 1 from public.set_kpi_target((select code from public.kpi_definitions order by code limit 1), ''company'', null, (now() at time zone ''Asia/Kolkata'')::date + 1, 80, null, (select max(updated_at) from public.kpi_targets where scope_type = ''company'' and kpi_code = (select code from public.kpi_definitions order by code limit 1)))', 'both', ''),
 ('kpi_definitions weights of a role', 'select 1 from public.set_kpi_weights(''hr'', null, (select jsonb_object_agg(code, weight) from public.kpi_definitions where role = ''hr'' and department_code is null), (select jsonb_object_agg(code, weight) from public.kpi_definitions where role = ''hr'' and department_code is null))', 'both', ''),
 ('kpi_definitions change', 'update public.kpi_definitions set weight = weight where code = (select code from public.kpi_definitions order by code limit 1)', 'both', ''),
 ('settings change', 'update public.settings set value = value where key = (select key from public.settings where key not like ''%integration%'' order by key limit 1)', 'both', ''),
 ('alert_rules change', 'update public.alert_rules set enabled = false where code = (select code from public.alert_rules where code not like ''integration%'' order by code limit 1)', 'both', ''),
 ('allowed_email_domains add', 'insert into public.allowed_email_domains (domain) values (''t211.test'')', 'both', 'PA'),
 ('sectors add', 'insert into public.sectors (code, name) values (''t211'', ''T211'')', 'both', 'PA'),
 ('services add', 'insert into public.services (unit_id, code, name) values ((select id from public.business_units where code = ''agency''), ''t211'', ''T211'')', 'both', 'PA'),
 ('business_units add', 'insert into public.business_units (code, name) values (''t211'', ''T211'')', 'both', 'PA'),
 ('departments add', 'insert into public.departments (unit_id, code, name) values ((select id from public.business_units where code = ''agency''), ''t211'', ''T211'')', 'both', 'HR PA'),
 ('role_profiles change', 'update public.role_profiles set home_page = home_page where role = ''employee''', 'both', 'HR PA'),
 ('role_profiles change the home page', 'update public.role_profiles set home_page = ''home/sales_exec'' where role = ''employee''', 'both', 'PA'),
 ('integration_connections add', 'insert into public.integration_connections (provider, account_ref) values (''linkedin'', ''99887766'')', 'both', 'PA'),
 ('integration_connections change', 'update public.integration_connections set account_ref = ''1234567891'' where id = ''71100000-0000-4000-8000-000000000072''', 'both', 'PA'),
 ('integration_connections change the status', 'update public.integration_connections set status = ''connected'' where id = ''71100000-0000-4000-8000-000000000072''', 'none', ''),
 ('import of invoices', 'select 1 where (public.import_start(''invoices'', ''x.csv'') ->> ''ok'')::boolean', 'both', 'FI PA'),
 ('import of people', 'select 1 where (public.import_start(''people'', ''x.csv'') ->> ''ok'')::boolean', 'both', 'HR PA'),
 ('import of content_items', 'select 1 where (public.import_start(''content_items'', ''x.csv'') ->> ''ok'')::boolean', 'both', 'PA'),
 ('import of people_private', 'select 1 where (public.import_start(''people_private'', ''x.csv'') ->> ''ok'')::boolean', 'none', 'HR PA'),
 ('audit log read', 'select 1 from public.audit_log limit 1', 'both', 'PA'),
 ('alerts note in the window', 'select 1 from public.alert_window_act(''71100000-0000-4000-8000-000000000053'', (select public.alert_window(''71100000-0000-4000-8000-000000000053'') ->> ''version''), ''note'', ''T211 note'')', 'both', 'DMH TL'),
 ('alerts make a task from one', 'select 1 from public.alert_make_task(''71100000-0000-4000-8000-000000000053'', ''T211 from an alert'')', 'both', 'DMH TL'),
 ('home what waits for a decision', 'select 1 where public.home_section(''{approvals}'') -> ''tiles'' ? ''approvals''', 'both', 'DMH OH SH SE SO AM TL EM HR TA FI CF CB'),
 ('audit log its page', 'select 1 from public.audit_coverage() limit 1', 'both', 'PA'),
 ('settings read their page', 'select 1 from public.settings_overview() limit 1', 'both', 'PA'),
 ('alert_rules read their page', 'select 1 from public.alert_rules_state() limit 1', 'both', 'PA'),
 ('hr_requests answer one about the Business Head', 'update public.hr_requests set status = ''resolved'' where id = ''71100000-0000-4000-8000-000000000180''', 'F: yes; BH: 0 rows', ''),
 ('hr_requests give one about the Business Head to HR', 'select 1 from public.give_request_to_hr(''71100000-0000-4000-8000-000000000180'', (select updated_at from public.hr_requests where id = ''71100000-0000-4000-8000-000000000180''))', 'F: yes; BH: 42501 You cannot give this request to HR', ''),
 ('setup_requests approve that somebody becomes HR', 'select 1 from public.decide_setup_request(''71100000-0000-4000-8000-000000000181'', true, null)', 'F: yes; BH: 42501 You cannot decide this request', ''),
 ('departments change the lead', 'select 1 from public.set_lead(''department'', (select id from public.departments where code = ''social_media''), null, (select lead_person_id from public.departments where code = ''social_media''))', 'both', ''),
 ('departments change the lead by hand', 'update public.departments set lead_person_id = null where code = ''social_media''', 'both', ''),
 ('business_units change the head', 'select 1 from public.set_lead(''unit'', (select id from public.business_units where code = ''agency''), null, (select head_person_id from public.business_units where code = ''agency''))', 'both', ''),
 ('departments who could lead one', 'select 1 from public.lead_choices(''department'', (select id from public.departments where code = ''social_media'')) limit 1', 'both', ''),
 ('departments who leads what', 'select 1 from public.lead_posts() limit 1', 'both', 'HR PA'),
 ('sows give one from a file a last day', 'select 1 from public.end_loaded_sow(''71100000-0000-4000-8000-000000000203'', ''end'', (now() at time zone ''Asia/Kolkata'')::date + 9, (select updated_at from public.sows where id = ''71100000-0000-4000-8000-000000000203''))', 'both', ''),
 ('sows take one from a file back', 'select 1 from public.end_loaded_sow(''71100000-0000-4000-8000-000000000203'', ''back'', null, (select updated_at from public.sows where id = ''71100000-0000-4000-8000-000000000203''))', 'both', ''),
 ('sows change one from a file by hand', 'update public.sows set end_on = start_on + 500 where id = ''71100000-0000-4000-8000-000000000203''', 'none', ''),
 ('import of contracts', 'select 1 where (public.import_start(''contracts'', ''x.csv'') ->> ''ok'')::boolean', 'both', 'SH PA'),
 ('import of sows', 'select 1 where (public.import_start(''sows'', ''x.csv'') ->> ''ok'')::boolean', 'both', 'PA'),
 ('import of sow_items', 'select 1 where (public.import_start(''sow_items'', ''x.csv'') ->> ''ok'')::boolean', 'both', 'PA'),
 ('import of payments', 'select 1 where (public.import_start(''payments'', ''x.csv'') ->> ''ok'')::boolean', 'both', 'FI PA');
--END MATRIX

-- A cover gives what it gave before this migration, never the rights of the two.
insert into public.people (id, work_email, full_name, role, unit_id, department_id, joined_on, employment_status)
select pg_temp.p(n), 't211.cover' || n || '@kigantoglobal.test', 'T211 cover ' || n, 'employee', pg_temp.unit('shared'), pg_temp.dept('finance'), pg_temp.today() - 90, 'active' from generate_series(15, 16) n;
update public.people set auth_user_id = id where id in (pg_temp.p(15), pg_temp.p(16));
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
select pg_temp.p(n - 14), pg_temp.p(n), pg_temp.today() - 1, pg_temp.today() + 5, '{approvals,alerts,remarks}' from generate_series(15, 16) n;

-- The user's answers of 27 December 2026: what is the Founder's alone. Nobody else could before, because there was no such thing.
insert into public.hr_requests (id, person_id, summary, founder_only) values (pg_temp.f(180), pg_temp.f(60), 'T211 about the Business Head', true);
insert into public.setup_requests (id, person_id, kind, scope_id, approver_id, created_by) values (pg_temp.f(181), pg_temp.f(60), 'hr_role', pg_temp.f(60), pg_temp.p(1), pg_temp.p(2));

-- What person p gets for statement q, undone: true when at least one row was written.
create function pg_temp.may(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute replace(q, '%me%', quote_literal(p));
    get diagnostics n = row_count;
    raise exception using errcode = 'XT007', message = case when n > 0 then 'yes' else '0 rows' end;
  exception
    when sqlstate 'XT007' then res := sqlerrm;
    when others then res := sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

create temp table r on commit drop as
select m.k, x.n, x.code, pg_temp.may(pg_temp.p(x.n), m.q) as answer
from m cross join (values (1, 'F'), (2, 'BH'), (3, 'DMH'), (4, 'OH'), (5, 'SH'), (6, 'SE'), (7, 'SO'), (8, 'AM'), (9, 'TL'), (10, 'EM'),
                          (11, 'HR'), (12, 'TA'), (13, 'FI'), (14, 'PA'), (15, 'CF'), (16, 'CB')) x(n, code);

select plan((select count(*)::int * 2 from m) + 3);

select is((select case count(*) filter (where answer = 'yes') when 2 then 'both' when 0 then 'none' else string_agg(code || ': ' || answer, '; ') end
           from r where r.k = m.k and r.n <= 2), m.top, m.label || ': the Business Head and the Founder')
from m order by m.k;
select is((select coalesce(string_agg(code, ' ' order by n) filter (where answer = 'yes'), '') from r where r.k = m.k and r.n > 2),
          m.others, m.label || ': the others, as before')
from m order by m.k;

-- A misspelt column or a missing record would read as a refusal: every "no" is a rule's or a policy's.
select is((select coalesce(string_agg(distinct m.label || ': ' || r.code || ' ' || r.answer, '; '), '') from r join m using (k)
           where r.answer !~ '^(yes|0 rows|42501|22023|P0001)'), '', 'no statement failed for a reason of its own');

-- Nothing is deleted, by anyone, in any table (G-02).
select is((select coalesce(string_agg(c.relname || ' ' || x.n, ', '), '') from pg_class c cross join generate_series(1, 14) x(n)
           where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
             and pg_temp.may(pg_temp.p(x.n), format('delete from public.%I', c.relname)) !~ '^42501'), '',
  'nobody deletes a row of any table');
-- The audit log takes no line by hand and no correction.
select is((select string_agg(distinct left(pg_temp.may(pg_temp.p(x.n), y.q), 5), ' ')
           from generate_series(1, 14) x(n), (values ('insert into public.audit_log (table_name, action) values (''brands'', ''update'')'),
                                                     ('update public.audit_log set table_name = ''x''')) y(q)), '42501',
  'nobody writes the audit log');

select * from finish();
rollback;

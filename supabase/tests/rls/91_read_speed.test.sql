-- P5 speed (20261227010000_41_read_speed): the read policies that compare with a set worked out once per statement show each
-- person exactly the rows that the function per row showed them before. The function per row still exists (write rules,
-- can_see_record); its call as it stood in the policy is written out here, so a later change of one side without the other
-- fails. Two rounds: the people as they are, then the same with grants, covers, places in teams and projects on top.
--   Who: the 14 roles; people who left, whose last day has passed or is today, who are banned, whose ban is over, who are on
--   leave; a Team Lead who leads nothing, an Account Manager without a brand; somebody signed in without a person; nobody.
--   What: every changed table with rows of all kinds: no brand, no department, a brand that left, a project without a brand,
--   restricted records, own records, handed over ones, grants and covers that ended yesterday or start tomorrow.
-- Fictional data, in this transaction, loaded with triggers off, and rolled back.
begin;
select plan(65);
set local statement_timeout = 0;

-- =====================================================================================================
-- Fixtures
-- =====================================================================================================
set local session_replication_role = replica;
create function pg_temp.id(p_kind text, i int) returns uuid language sql immutable as $$ select md5('t91:' || p_kind || ':' || i)::uuid $$;
-- One of a list, the same every time; a null in the list is a case like any other.
create function pg_temp.pick(p anyarray, p_seed text, i int) returns anyelement language sql immutable as $$
  select p[1 + (('x' || substr(md5(p_seed || i), 1, 7))::bit(28)::int % cardinality(p))] $$;
create function pg_temp.dept(p_code text) returns uuid language sql stable as $$ select id from public.departments where code = p_code $$;
create function pg_temp.unit(p_code text) returns uuid language sql stable as $$ select id from public.business_units where code = p_code $$;

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
insert into public.people (id, auth_user_id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, exit_on)
select pg_temp.id('p', i), pg_temp.id('p', i), 't91.p' || i || '@kigantoglobal.test', x.name, x.role::public.app_role, d.unit_id, d.id, x.boss::uuid,
       x.status::public.employment_status, private.today() + x.days
from (values
  (1, 'Left', 'digital_marketing_head', 'social_media', null, 'exited', -30),
  (2, 'Last day was yesterday', 'team_lead', 'seo', 'a0000000-0000-4000-8000-000000000003', 'notice', -1),
  (3, 'Last day is today', 'employee', 'social_media', 'a0000000-0000-4000-8000-000000000009', 'notice', 0),
  (4, 'Banned', 'business_head', 'management', null, 'active', null),
  (5, 'Ban is over', 'employee', 'studio', 'a0000000-0000-4000-8000-000000000004', 'active', null),
  (6, 'On leave', 'team_lead', 'tech', 'a0000000-0000-4000-8000-000000000004', 'on_leave', null),
  (7, 'Leads nothing', 'team_lead', 'performance_ads', 'a0000000-0000-4000-8000-000000000003', 'active', null),
  (8, 'No brand', 'account_manager', 'account_management', 'a0000000-0000-4000-8000-000000000005', 'active', null),
  (9, 'Below the employee', 'employee', 'social_media', 'a0000000-0000-4000-8000-000000000010', 'active', null),
  (10, 'Second Account Manager', 'account_manager', 'account_management', 'a0000000-0000-4000-8000-000000000005', 'active', null),
  (11, 'Studio person', 'employee', 'studio', 'a0000000-0000-4000-8000-000000000004', 'active', null)
) x(i, name, role, dept, boss, status, days) join public.departments d on d.code = x.dept;
insert into auth.users (id, email, banned_until)
values (pg_temp.id('p', 4), 't91.p4@kigantoglobal.test', now() + interval '1 day'), (pg_temp.id('p', 5), 't91.p5@kigantoglobal.test', now() - interval '1 day');
update public.departments set lead_person_id = pg_temp.id('p', 2) where code = 'seo';      -- led by somebody whose last day has passed
update public.departments set lead_person_id = pg_temp.id('p', 6) where code = 'tech';
update public.departments set lead_person_id = 'a0000000-0000-4000-8000-000000000009' where code = 'influencer';  -- the second one they lead
update public.business_units set head_person_id = 'a0000000-0000-4000-8000-000000000004' where code in ('studio', 'tech');
update public.business_units set head_person_id = pg_temp.id('p', 1) where code = 'ai_studio';  -- headed by somebody who left

create temp table who (n int primary key, who text, uid uuid) on commit drop;
insert into who
select row_number() over (order by p.id::text like 'a0%' desc, p.id), p.role || case when p.id::text like 'a0%' then '' else ' (' || p.full_name || ')' end, p.id
from public.people p where p.auth_user_id is not null;
insert into who values (90, 'signed in without a person', '0f000000-0000-4000-8000-0000000000ff'), (91, 'nobody', null);

insert into public.brands (id, slug, name, kind, status, account_manager_id)
select pg_temp.id('b', i), 't91-b' || i, 'T91 brand ' || i, (case when i = 3 then 'internal' else 'client' end)::public.brand_kind,
       (case when i = 2 then 'churned' else 'active' end)::public.brand_status, pg_temp.id('p', 10)
from generate_series(1, 5) i;   -- not of the seeded Account Manager; 2 left, 3 is internal
create temp table l on commit drop as
select array(select id from public.people order by id) as ppl, array(select id from public.people order by id) || array[null::uuid, null, null] as ppl0,
       array(select id from public.brands order by id) as br, array(select id from public.brands order by id) || array[null::uuid, null] as br0,
       array(select id from public.departments order by id) as de, array(select id from public.departments order by id) || array[null::uuid, null] as de0,
       array(select id from public.business_units order by id) as un, array(select id from public.services order by code) as sv,
       array(select id from public.opportunities order by id) as op0;
insert into public.contracts (id, brand_id, pricing_model, status, start_on)
select pg_temp.id('c', i), pg_temp.pick(l.br, 'cb', i), 'retainer', (array['active', 'draft', 'paused', 'ended', 'cancelled'])[1 + i % 5]::public.contract_status, '2026-01-01'
from generate_series(1, 15) i, l;
insert into public.contract_services (id, contract_id, service_id, end_on, monthly_fee)
select pg_temp.id('cs', i), pg_temp.id('c', 1 + i % 15), pg_temp.pick(l.sv, 'cs', i), private.today() + (array[null, -1, 0, 30])[1 + i % 4], 1000 * i
from generate_series(1, 25) i, l;
insert into public.brand_members (id, brand_id, person_id, role_on_brand, from_date, to_date)
select pg_temp.id('bm', i), pg_temp.pick(l.br, 'mb', i), pg_temp.pick(l.ppl, 'mp', i), 'executor', '2026-01-01', private.today() + (array[null, -1, 0])[1 + i % 3]
from generate_series(1, 14) i, l on conflict do nothing;
insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id)
select pg_temp.id('pr', i), 'T91-' || i, pg_temp.pick(l.br0, 'pb', i), pg_temp.pick(l.un, 'pu', i), pg_temp.pick(l.de0, 'pd', i), 'T91 project ' || i, 'internal', pg_temp.pick(l.ppl, 'po', i)
from generate_series(1, 14) i, l;
insert into public.project_members (id, project_id, person_id)
select pg_temp.id('pm', i), pg_temp.id('pr', i), pg_temp.pick(l.ppl, 'pm', i) from generate_series(1, 10) i, l;
-- Access: unit, department, brand and project, each once running, once ended yesterday. Covers: running, ended yesterday, from
-- tomorrow, for something else, and from somebody who left.
insert into public.access_grants (id, person_id, scope_type, scope_id, expires_at)
select pg_temp.id('g', i), x.p::uuid, x.t::public.scope_type, x.s, now() + make_interval(days => x.d)
from (values
  (1, 'a0000000-0000-4000-8000-000000000006', 'unit', pg_temp.unit('studio'), -1), (2, 'a0000000-0000-4000-8000-000000000006', 'brand', pg_temp.id('b', 1), 5),
  (3, 'a0000000-0000-4000-8000-000000000010', 'department', pg_temp.dept('tech'), -1), (4, 'a0000000-0000-4000-8000-000000000012', 'department', pg_temp.dept('hr'), 5),
  (5, 'a0000000-0000-4000-8000-000000000013', 'unit', pg_temp.unit('agency'), -1), (6, 'a0000000-0000-4000-8000-000000000010', 'project', pg_temp.id('pr', 3), 5),
  (7, 'a0000000-0000-4000-8000-000000000014', 'brand', pg_temp.id('b', 1), 5), (8, 'a0000000-0000-4000-8000-000000000009', 'project', pg_temp.id('pr', 4), -1)) x(i, p, t, s, d);
-- Ending at this very moment (over), and a moment later (not over).
insert into public.access_grants (id, person_id, scope_type, scope_id, expires_at) values
  (pg_temp.id('g', 20), 'a0000000-0000-4000-8000-000000000012', 'brand', pg_temp.id('b', 2), now()),
  (pg_temp.id('g', 21), 'a0000000-0000-4000-8000-000000000012', 'brand', pg_temp.id('b', 4), now() + interval '1 microsecond'),
  (pg_temp.id('g', 22), 'a0000000-0000-4000-8000-000000000013', 'department', pg_temp.dept('studio'), now()),
  (pg_temp.id('g', 23), 'a0000000-0000-4000-8000-000000000006', 'department', pg_temp.dept('seo'), now() + interval '1 microsecond');
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers)
select pg_temp.id('d', i), f, t::uuid, private.today() + a, private.today() + b, c::text[]
from (values
  (1, 'a0000000-0000-4000-8000-000000000009'::uuid, 'a0000000-0000-4000-8000-000000000010', -9, -1, '{approvals}'),
  (2, 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000008', 1, 9, '{approvals}'),
  (3, 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000006', -1, 9, '{alerts}'),
  (4, pg_temp.id('p', 1), 'a0000000-0000-4000-8000-000000000010', -1, 9, '{approvals}'),
  (5, 'a0000000-0000-4000-8000-000000000009', pg_temp.id('p', 11)::text, -1, 9, '{approvals}')) x(i, f, t, a, b, c);

-- Who owns, raised, reviews or approves is everybody in turn (person(i)): most of those rights hold for some roles only.
create function pg_temp.person(i int) returns uuid language sql stable as $$ select ppl[1 + i % cardinality(ppl)] from l $$;
insert into public.opportunities (id, code, company_name, source, owner_id, account_manager_id, brand_id)
select pg_temp.id('o', i), 'T91-' || i, 'T91 company ' || i, 'website', pg_temp.pick(l.ppl0, 'oo', i), case when i % 2 = 0 then pg_temp.pick(l.ppl0, 'oa', i) else 'a0000000-0000-4000-8000-000000000008' end, pg_temp.pick(l.br0, 'ob', i)
from generate_series(1, 14) i, l;
insert into public.tasks (id, key, title, brand_id, project_id, department_id, assigned_by, assignee_id, reviewer_id, due_at)
select pg_temp.id('t', i), 'T91-' || i, 'T91 task ' || i, pg_temp.pick(l.br0, 'tb', i), case when i % 3 = 0 then pg_temp.id('pr', 1 + i % 14) end, pg_temp.pick(l.de, 'td', i),
       pg_temp.pick(l.ppl, 'ta', i), pg_temp.pick(l.ppl, 'tw', i), pg_temp.pick(l.ppl0, 'tr', i), now()
from generate_series(1, 25) i, l;
insert into public.daily_updates (id, person_id, work_date, completed, submitted_at)
select pg_temp.id('du', i), l.ppl[1 + i % cardinality(l.ppl)], private.today() - i / cardinality(l.ppl), 'T91', now() from generate_series(1, 30) i, l;
insert into public.daily_update_items (id, daily_update_id) select pg_temp.id('dui', i), pg_temp.id('du', i) from generate_series(1, 30) i;
insert into public.studio_items (id, brand_id, type, title, owner_id, due_on)
select pg_temp.id('si', i), pg_temp.pick(l.br, 'sb', i), 'video', 'T91 item', pg_temp.person(i), private.today() from generate_series(1, 25) i, l;
insert into public.social_accounts (id, brand_id, platform, handle) select pg_temp.id('sa', i), l.br[i], 'instagram', 't91' || i from generate_series(1, 11) i, l;
insert into public.social_metrics_daily (social_account_id, date) select pg_temp.id('sa', i), '2026-01-01' from generate_series(1, 11) i;
insert into public.content_items (id, brand_id, format, title, planned_publish_at, owner_id, designer_id, studio_item_id)
select pg_temp.id('ci', i), pg_temp.pick(l.br, 'cb2', i), 'post', 'T91 post', now(), case when i <= 25 then pg_temp.person(i) else l.ppl[1] end, case when i > 25 then pg_temp.person(i) end,
       case when i % 4 = 0 then pg_temp.id('si', 1 + i % 25) end
from generate_series(1, 50) i, l;
insert into public.ad_accounts (id, brand_id, platform, external_id) select pg_temp.id('aa', i), l.br[i], 'meta', (91000 + i)::text from generate_series(1, 11) i, l;
insert into public.ad_campaigns (id, ad_account_id, external_id) select pg_temp.id('ac', i), pg_temp.id('aa', i), (92000 + i)::text from generate_series(1, 11) i;
insert into public.ad_change_log (id, ad_account_id, change, reason) select pg_temp.id('al', i), pg_temp.id('aa', i), 'x', 'x' from generate_series(1, 11) i;
insert into public.ad_metrics_daily (ad_account_id, date) select pg_temp.id('aa', i), '2026-01-01' from generate_series(1, 11) i;
insert into public.ad_spend_intraday (ad_account_id, captured_at, spend_today) select pg_temp.id('aa', i), now(), 1 from generate_series(1, 11) i;
insert into public.tracking_checks (id, ad_account_id, checked_on, pixel_ok) select pg_temp.id('tc', i), pg_temp.id('aa', i), '2026-01-01', true from generate_series(1, 11) i;
insert into public.ad_creatives (id, ad_account_id, external_ad_id, studio_item_id)
select pg_temp.id('cr', i), pg_temp.id('aa', 1 + i % 11), (93000 + i)::text, case when i % 2 = 0 then pg_temp.id('si', i) end from generate_series(1, 22) i;
insert into public.seo_sites (id, brand_id, domain) select pg_temp.id('se', i), l.br[i], 't91-' || i || '.test' from generate_series(1, 11) i, l;
insert into public.influencer_campaigns (id, brand_id, name) select pg_temp.id('ic', i), l.br[i], 'T91' from generate_series(1, 11) i, l;
insert into public.creators (id, name, handle, platform, sector_id) select pg_temp.id('cc', i), 'T91', 't91' || i, 'instagram', (select id from public.sectors order by id limit 1) from generate_series(1, 14) i;
insert into public.campaign_creators (id, campaign_id, creator_id) select pg_temp.id('ccr', i), pg_temp.id('ic', 1 + i % 11), pg_temp.id('cc', 1 + i % 12) from generate_series(1, 14) i;
insert into public.competitors (id, brand_id, name) select pg_temp.id('co', i), l.br[i], 'T91' from generate_series(1, 11) i, l;
insert into public.competitor_snapshots (id, competitor_id, captured_on) select pg_temp.id('cos', i), pg_temp.id('co', i), '2026-01-01' from generate_series(1, 11) i;
insert into public.invoices (id, brand_id, kind, amount) select pg_temp.id('in', i), l.br[1 + i % 11], 'tax_invoice', 100 from generate_series(1, 13) i, l;
insert into public.payments (id, invoice_id, amount, received_on) select pg_temp.id('pa', i), pg_temp.id('in', i), 100, '2026-01-01' from generate_series(1, 13) i;
insert into public.sows (id, brand_id, opportunity_id, version)
select pg_temp.id('sw', i), case when i % 4 <> 0 then pg_temp.pick(l.br0, 'wb', i) end, case when i % 3 <> 1 then pg_temp.id('o', 1 + i % 14) end, 91 + i from generate_series(1, 20) i, l;
insert into public.sow_items (id, sow_id, service_id, deliverable, owner_department_id, owner_person_id, archived_at)
select pg_temp.id('swi', i), pg_temp.id('sw', 1 + i % 18), pg_temp.pick(l.sv, 'wv', i), 'T91', pg_temp.pick(l.de0, 'wd', i), pg_temp.pick(l.ppl0, 'wp', i), case when i % 5 = 0 then now() end
from generate_series(1, 30) i, l;
insert into public.sow_items (id, sow_id, service_id, deliverable, owner_person_id)
select pg_temp.id('swo', i), pg_temp.id('sw', 1 + i % 20), pg_temp.pick(l.sv, 'wo', i), 'T91', pg_temp.person(i) from generate_series(1, 25) i, l;
insert into public.proposals (id, opportunity_id, version, prepared_by) select pg_temp.id('pp', i), pg_temp.id('o', 1 + i % 14), 90 + i, pg_temp.person(i) from generate_series(1, 25) i;
insert into public.proposal_follow_ups (id, proposal_id, channel, outcome) select pg_temp.id('pf', i), pg_temp.id('pp', i), 'call', 'T91' from generate_series(1, 25) i;
insert into public.handoffs (id, from_department_id, to_department_id, requested_by, due_on)
select pg_temp.id('h', i), pg_temp.pick(l.de, 'hf', i), pg_temp.pick(l.de, 'ht', i), pg_temp.pick(l.ppl0, 'hr', i), private.today() from generate_series(1, 25) i, l;
insert into public.blockers (id, task_id, project_id, brand_id, raised_by, owner_id, status)
select pg_temp.id('bl', i), case when i % 3 = 0 then pg_temp.id('t', 1 + i % 25) end, case when i % 4 = 0 then pg_temp.id('pr', 1 + i % 14) end, pg_temp.pick(l.br0, 'bb', i),
       case when i = 1 then 'a0000000-0000-4000-8000-000000000001' else pg_temp.pick(l.ppl0, 'br', i) end, pg_temp.pick(l.ppl0, 'bo', i), case when i % 5 = 0 then 'resolved' else 'open' end::public.blocker_status
from generate_series(1, 36) i, l;
insert into public.blockers (id, raised_by, owner_id, status)
select pg_temp.id('blo', i), case when i <= 25 then pg_temp.person(i) end, case when i > 25 then pg_temp.person(i) end, 'open' from generate_series(1, 50) i;
insert into public.decisions (id, title, owner_id, decider_id, required_by) select pg_temp.id('de', i), 'T91', l.ppl0[1 + i % cardinality(l.ppl0)], l.ppl[1], private.today() from generate_series(1, 28) i, l;
insert into public.department_summaries (id, department_id, week_start) select pg_temp.id('ds', i), l.de[i], '2026-01-05' from generate_series(1, 14) i, l;
insert into public.task_templates (id, name, items, department_id) select pg_temp.id('tt', i), 'T91', '[]', l.de0[i] from generate_series(1, 15) i, l;
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, brand_id)
select pg_temp.id('me', i), (array['client_call', 'internal', 'interview'])[1 + i % 3]::public.meeting_kind, 'T91', now(), now() + interval '1 hour', pg_temp.pick(l.ppl0, 'mo', i), pg_temp.pick(l.br0, 'mb2', i)
from generate_series(1, 25) i, l;
insert into public.meeting_participants (id, meeting_id, person_id, external_email, removed_at)
select pg_temp.id('mp', i), pg_temp.id('me', 1 + i % 23), case when i % 9 <> 0 then pg_temp.pick(l.ppl, 'mq', i) end, case when i % 9 = 0 then 't91@example.test' end, case when i % 4 = 0 then now() end
from generate_series(1, 30) i, l on conflict do nothing;
insert into public.leave_requests (id, person_id, from_date, to_date, kind) select pg_temp.id('le', i), l.ppl[i], '2026-01-01', '2026-01-01', 'casual' from generate_series(1, 25) i, l where i <= cardinality(l.ppl);
insert into public.person_setup_steps (id, person_id, step_code, label, link_path) select pg_temp.id('ps', i), l.ppl[i], 't91', 'T91', '/' from generate_series(1, 25) i, l where i <= cardinality(l.ppl);
insert into public.employee_onboarding_items (id, person_id, item, category, owner_id)
select pg_temp.id('eo', i), l.ppl[i], 'T91', (array['it', 'hr', null])[1 + i % 3], pg_temp.pick(l.ppl0, 'eo', i) from generate_series(1, 25) i, l where i <= cardinality(l.ppl);
insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on, status)
select pg_temp.id('pv', i), l.ppl[1 + i % cardinality(l.ppl)], 'T91-' || i, pg_temp.person(i * 7), private.today(), (array['draft', 'submitted', 'acknowledged', 'cancelled'])[1 + i % 4]::public.perf_review_status
from generate_series(1, 50) i, l;
insert into public.setup_requests (id, kind, scope_id, person_id, approver_id, status)
select pg_temp.id('sr', i), 'brand_member', pg_temp.id('scope', i), pg_temp.pick(l.ppl, 'sp', i), pg_temp.person(i * 7), 'pending' from generate_series(1, 25) i, l;
insert into public.joiner_setups (id, work_email, full_name, status, manager_id)
select pg_temp.id('js', i), 't91.j' || i || '@kigantoglobal.test', 'T91', (array['draft', 'submitted', 'created', 'created'])[1 + i % 4]::public.joiner_setup_status, l.ppl0[1 + i / 2] from generate_series(1, 50) i, l;
insert into public.work_sheets (id, person_id, setup_by) select pg_temp.id('ws', i), l.ppl[i], 'hr' from generate_series(1, 25) i, l where i <= cardinality(l.ppl);
insert into public.work_sheet_columns (id, work_sheet_id, col_key, label, col_type, col_order) select pg_temp.id('wc', i), pg_temp.id('ws', i), 't91', 'T91', 'text', 1 from generate_series(1, 25) i;
insert into public.work_sheet_rows (id, work_sheet_id, person_id, row_key, cells, read_at) select pg_temp.id('wr', i), pg_temp.id('ws', i), pg_temp.pick(l.ppl, 'wr', i), 't91-' || i, '{}', now() from generate_series(1, 25) i, l;
insert into public.requisitions (id, department_id, role_title) select pg_temp.id('rq', i), l.de[i], 'T91' from generate_series(1, 14) i, l;
insert into public.requisition_events (id, requisition_id, kind) select pg_temp.id('re', i), pg_temp.id('rq', i), 'x' from generate_series(1, 14) i;
insert into public.candidates (id, requisition_id, name) select pg_temp.id('ca', i), pg_temp.id('rq', i), 'T91' from generate_series(1, 14) i;
insert into public.candidate_stages (id, candidate_id, to_stage) select pg_temp.id('cg', i), pg_temp.id('ca', i), 'screened' from generate_series(1, 14) i;
insert into public.interviews (id, candidate_id) select pg_temp.id('iv', i), pg_temp.id('ca', i) from generate_series(1, 14) i;
insert into public.interview_feedback (id, interview_id, person_id) select pg_temp.id('if', i), pg_temp.id('iv', i), l.ppl[1] from generate_series(1, 14) i, l;
-- Scorecards of people, departments and units, of the company, and of KPIs made of money.
create temp table card on commit drop as
select row_number() over ()::int as i, x.t, x.id, k.code
from (select 'person' as t, unnest(ppl) as id from l union all select 'department', unnest(de) from l union all select 'unit', unnest(un) from l union all select 'company', null) x
cross join (select unnest(array[(select min(code) from public.kpi_definitions where unit = 'inr'), 'ADS-02', (select min(code) from public.kpi_definitions where unit <> 'inr' and code not in ('ADS-02', 'ADS-05'))]) as code) k;
insert into public.kpi_targets (id, kpi_code, scope_type, scope_id, period_type, target_value, effective_from) select pg_temp.id('kt', i), code, t, id, 'month', 1, '2026-01-01' from card where i % 2 = 0;
insert into public.kpi_measurements (id, kpi_code, subject_type, subject_id, period_start, period_end) select pg_temp.id('km', i), code, t, id, '2026-01-01', '2026-01-31' from card where i % 2 = 1;
insert into public.access_requests (id, person_id, scope_type, scope_id, reason) select pg_temp.id('ar', i), l.ppl[1 + i * 2], 'brand', l.br[1 + i % 11], 'T91' from generate_series(1, 9) i, l;
insert into public.client_issues (id, brand_id, summary, raised_on) select pg_temp.id('is', i), l.br[i], 'T91', now() from generate_series(1, 11) i, l;
insert into public.client_reports (id, brand_id, kind, period_start, period_end, due_at) select pg_temp.id('rp', i), l.br[i], 'monthly', '2026-01-01', '2026-01-31', now() from generate_series(1, 11) i, l;

-- A record of every kind there is, and one that does not exist.
create temp table rec on commit drop as
select row_number() over (order by x.kind, x.n)::int as i, x.kind, x.id
from (
  select k.kind, n, pg_temp.id(k.pre, n) as id
  from (values ('task', 't', 12), ('project', 'pr', 8), ('content_item', 'ci', 10), ('studio_item', 'si', 8), ('opportunity', 'o', 8), ('invoice', 'in', 6),
               ('ad_account', 'aa', 7), ('ad_creative', 'cr', 8), ('social_account', 'sa', 5), ('meeting', 'me', 9), ('daily_update', 'du', 10), ('department_summary', 'ds', 8),
               ('blocker', 'bl', 12), ('handoff', 'h', 8), ('decision', 'de', 8), ('contract', 'c', 6), ('sow', 'sw', 10), ('client_issue', 'is', 4), ('client_report', 'rp', 4),
               ('access_request', 'ar', 5), ('setup_request', 'sr', 4), ('joiner_setup', 'js', 4), ('candidate', 'ca', 3), ('leave_request', 'le', 3), ('performance_review', 'pv', 4),
               ('monthly_deliverable', 'none', 1), ('task', 'none', 1), ('no_such_kind', 'none', 1)) k(kind, pre, m) cross join generate_series(1, k.m) n
  union all select 'brand', n, br[n] from l, generate_series(1, 11) n
  union all select 'person', n, ppl[n] from l, generate_series(1, 6) n
  union all select 'department', n, de[n] from l, generate_series(1, 5) n) x;
-- Alerts: every rule, all levels, owners who handed theirs over, with and without a department.
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, department_id, owner_id, rule_owner_id, severity, title, detail, link_path, escalation_level, state)
select pg_temp.id('a', r.i), pg_temp.pick(array(select code from public.alert_rules order by code), 'ar', r.i), 't91:' || r.i, r.kind, r.id, pg_temp.pick(l.de0, 'ad', r.i), pg_temp.pick(l.ppl, 'ao', r.i),
       case when r.i % 3 = 0 then pg_temp.pick(l.ppl, 'aq', r.i) end, 'low', 'T91', 'T91', '/', r.i % 4, (array['open', 'resolved'])[1 + r.i % 2]::public.alert_state
from rec r, l;
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, department_id, owner_id, rule_owner_id, severity, title, detail, link_path, escalation_level)
select pg_temp.id('a', 1000 + n * 10 + v), x.code, 't91r:' || n || ':' || v, case v when 1 then 'thread' else 'no_such_kind' end, pg_temp.id('th', n), pg_temp.pick(l.de0, 'xd' || v, n::int),
       pg_temp.pick(l.ppl, 'xo' || v, n::int), pg_temp.pick(l.ppl0, 'xq' || v, n::int), 'low', 'T91', 'T91', '/', 1 + (n + v) % 3
from (select code, row_number() over (order by code)::int as n from public.alert_rules) x cross join generate_series(1, 1) v, l;
insert into public.alert_events (id, alert_id, kind) select pg_temp.id('ae', r.i), pg_temp.id('a', r.i), 'raised' from rec r;
-- Remarks: on each kind, on pages, scorecards and alerts.
insert into public.threads (id, record_type, record_id, page_key, record_label) select pg_temp.id('th', r.i), r.kind, r.id, 'tasks', 'T91' from rec r;
insert into public.threads (id, record_type, record_id, page_key, record_label)
select pg_temp.id('tp', n::int), 'page', case when n = 3 then pg_temp.id('none', 1) end, k, 'T91' from (select page_key, row_number() over (order by page_key) as n from threads.pages() union all select 'no_such_page', 99) x(k, n);
insert into public.threads (id, record_type, record_id, page_key, anchor, record_label) select pg_temp.id('tk', i), 'kpi', id, 'kpis', case when i % 4 <> 0 then 'kpi:' || code end, 'T91' from card where i % 3 <> 1 or t = 'company';
insert into public.threads (id, record_type, record_id, page_key, record_label) select pg_temp.id('ta', row_number() over (order by a.id)::int), 'alert', a.id, 'tasks', 'T91'
from (select x.*, row_number() over (order by x.rule_code, x.id) as n from public.alerts x where x.title = 'T91' and x.escalation_level > 0) a where a.n % 3 = 0;
insert into public.thread_messages (id, thread_id, author_id, body) select md5('m' || t.id)::uuid, t.id, l.ppl[1], 'T91' from l, (select id, row_number() over (order by record_type, id) as n from public.threads where record_label = 'T91') t where t.n % 9 = 0;
insert into public.thread_participants (thread_id, person_id, role) select m.thread_id, pg_temp.pick(l.ppl, m.thread_id::text, 1), 'watcher' from public.thread_messages m, l where m.body = 'T91';
insert into public.message_reactions (message_id, person_id, emoji) select m.id, l.ppl[1], 'ok' from public.thread_messages m, l where m.body = 'T91';
set local session_replication_role = origin;

-- =====================================================================================================
-- What is compared
-- =====================================================================================================
-- For each changed table: what names a row, and what its read policy was (called t here).
create temp table was (n int generated always as identity, tbl text primary key, key text not null default 'id', cond text not null) on commit drop;
insert into was (tbl, cond) values
  ('ad_accounts', $$public.can_see_brand_work(t.brand_id, 'performance_ads')$$),
  ('social_accounts', $$public.can_see_brand_work(t.brand_id, 'social_media')$$),
  ('seo_sites', $$public.can_see_brand_work(t.brand_id, 'seo')$$),
  ('influencer_campaigns', $$public.can_see_brand_work(t.brand_id, 'influencer')$$),
  ('studio_items', $$public.can_see_studio_item_row(t.brand_id, t.owner_id)$$),
  ('contracts', $$public.can_see_brand_fees(t.brand_id)$$),
  ('invoices', $$public.can_see_brand_fees(t.brand_id)$$),
  ('contract_services', $$public.can_see_contract_services(t.contract_id)$$),
  ('sows', $$public.can_see_sow_row(t.id, t.brand_id, t.opportunity_id)$$),
  ('handoffs', $$public.can_see_handoff_for(t.from_department_id, t.to_department_id, t.requested_by)$$),
  ('task_templates', $$public.can_see_department(t.department_id) or (t.department_id is null and public.current_person_id() is not null)$$),
  ('department_summaries', $$public.can_see_department_summary(t.department_id)$$),
  ('decisions', $$public.can_see_decision_row(t.owner_id)$$),
  ('meetings', $$public.can_see_meeting_row(t.id, t.kind, t.organizer_id)$$),
  ('daily_updates', $$public.can_see_person_work(t.person_id) or public.my_role() = 'hr'$$),
  ('leave_requests', $$public.can_see_person(t.person_id)$$),
  ('person_setup_steps', $$public.can_see_person(t.person_id)$$),
  ('employee_onboarding_items', $$public.can_see_onboarding_item(t.person_id, t.owner_id, t.category)$$),
  ('performance_reviews', $$public.can_see_performance_review_row(t.person_id, t.reviewer_id, t.status)$$),
  ('setup_requests', $$public.can_see_setup_request_row(t.person_id, t.approver_id)$$),
  ('joiner_setups', $$public.can_see_joiner_setup_row(t.status, t.manager_id)$$),
  ('work_sheets', $$public.can_see_person(t.person_id) or public.my_role() = 'portal_admin'$$),
  ('requisitions', $$public.can_see_requisition(t.department_id)$$),
  ('creators', $$public.can_see_creator(t.id)$$),
  ('kpi_targets', $$public.can_see_kpi(t.kpi_code, t.scope_type, t.scope_id)$$),
  ('kpi_measurements', $$public.can_see_kpi(t.kpi_code, t.subject_type, t.subject_id)$$),
  ('ad_campaigns', $$public.can_see_ad_account(t.ad_account_id)$$),
  ('ad_change_log', $$public.can_see_ad_account(t.ad_account_id)$$),
  ('ad_metrics_daily', $$public.can_see_ad_account(t.ad_account_id)$$),
  ('tracking_checks', $$public.can_see_ad_account(t.ad_account_id)$$),
  ('ad_creatives', $$public.can_see_ad_account(t.ad_account_id) or (t.studio_item_id is not null and public.can_see_studio_item(t.studio_item_id))$$),
  ('campaign_creators', $$public.can_see_influencer_campaign(t.campaign_id)$$),
  ('competitor_snapshots', $$public.can_see_competitor(t.competitor_id)$$),
  ('candidates', $$public.can_see_candidates_of(t.requisition_id)$$),
  ('requisition_events', $$public.can_see_candidates_of(t.requisition_id)$$),
  ('candidate_stages', $$public.can_see_candidate(t.candidate_id)$$),
  ('interviews', $$public.can_see_candidate(t.candidate_id)$$),
  ('interview_feedback', $$public.can_see_interview(t.interview_id)$$),
  ('payments', $$public.can_see_invoice(t.invoice_id)$$),
  ('sow_items', $$public.can_see_sow(t.sow_id)$$),
  ('proposal_follow_ups', $$public.can_see_proposal(t.proposal_id)$$),
  ('meeting_participants', $$public.can_see_meeting(t.meeting_id)$$),
  ('daily_update_items', $$public.can_see_daily_update(t.daily_update_id)$$),
  ('work_sheet_columns', $$public.can_see_work_sheet(t.work_sheet_id)$$),
  ('work_sheet_rows', $$public.can_see_work_sheet(t.work_sheet_id) and public.can_see_person(t.person_id)$$),
  ('content_items', $$public.can_see_content_item_row(t.brand_id, t.studio_item_id, t.owner_id, t.designer_id)$$),
  ('blockers', $$public.can_see_blocker_for(t.task_id, t.project_id, t.brand_id, t.raised_by, t.owner_id)$$),
  ('threads', $$public.can_see_thread_record(t.record_type, t.record_id, case when t.record_type = 'kpi' then t.anchor else t.page_key end)$$),
  ('thread_messages', $$public.can_see_thread(t.thread_id)$$),
  ('alerts', $$public.can_see_alert_for(t.owner_id, t.rule_code) or public.can_see_record(t.record_type, t.record_id)
     or (t.escalation_level > 0 and public.can_see_alert_reached(t.rule_code, coalesce(t.rule_owner_id, t.owner_id), t.department_id, t.escalation_level))$$);
insert into was (tbl, key, cond) values
  ('ad_spend_intraday', $$t.ad_account_id || ' ' || t.captured_at$$, $$public.can_see_ad_account(t.ad_account_id)$$),
  ('social_metrics_daily', $$t.social_account_id || ' ' || t.date$$, $$public.can_see_social_account(t.social_account_id)$$),
  ('thread_participants', $$t.thread_id || ' ' || t.person_id$$, $$public.can_see_thread(t.thread_id)$$),
  ('message_reactions', $$t.message_id || ' ' || t.person_id$$, $$public.can_see_message(t.message_id)$$);
-- And what is no policy: the lines of a contract with their money, home (open blockers, handoffs to accept), the updates board,
-- and the Alerts tab (below its limit of 300 here).
create temp table was_other (tbl text primary key, now_sql text not null, was_sql text not null) on commit drop;
insert into was_other values
  ('contract_services_public', $$select v.id || ' ' || coalesce(v.brand_id::text, '-') || ' ' || coalesce(v.monthly_fee::text, 'hidden') as key from public.contract_services_public v$$,
   $$select cs.id || ' ' || coalesce(h.brand_id::text, '-') || ' ' || coalesce(h.monthly_fee::text, 'hidden') as key
     from public.contract_services cs left join lateral private.contract_services_hidden(cs.id) h on true where public.can_see_contract_services(cs.contract_id)$$),
  ('home_blockers', $$select b.id::text as key from private.home_blockers() b$$,
   $$select b.id::text as key from public.blockers b where b.status = 'open' and (public.is_top() or public.can_see_blocker_for(b.task_id, b.project_id, b.brand_id, b.raised_by, b.owner_id))$$),
  ('home_waiting, handoffs', $$select w.record_id::text as key from private.home_waiting() w where w.key = 'handoff'$$,
   $$select h.id::text as key from public.handoffs h where h.status = 'requested' and public.my_role() <> 'portal_admin'
       and public.can_edit_handoff_for(h.from_department_id, h.to_department_id, h.requested_by)
       and public.can_write_handoff(h.id, h.from_department_id, h.to_department_id, h.brand_id, h.task_id, h.requested_by, 'accepted', public.current_person_id(), now())$$),
  ('my_alerts', $$select a.id || ' ' || a.why as key from public.my_alerts() a$$,
   $$select x.id || ' ' || x.why as key
     from (select a.*, case when a.owner_id = me.id then 'owner'
                            when coalesce(a.escalation_level, 0) > 0
                                 and public.can_see_alert_reached(a.rule_code, coalesce(a.rule_owner_id, a.owner_id), a.department_id, a.escalation_level) then 'escalated'
                            when public.delegated_to_me(a.owner_id, 'alerts') then 'cover' end as why
           from public.alerts a, (select public.current_person_id() as id) me
           where a.state in ('open', 'acknowledged', 'snoozed') and me.id is not null
             -- the function reads as the caller: the alerts policy as it was
             and (public.can_see_alert_for(a.owner_id, a.rule_code) or public.can_see_record(a.record_type, a.record_id)
                  or (a.escalation_level > 0 and public.can_see_alert_reached(a.rule_code, coalesce(a.rule_owner_id, a.owner_id), a.department_id, a.escalation_level)))
          ) x where x.why is not null$$),
  ('daily_update_board', $$select b.person_id || ' ' || b.day || ' ' || coalesce(b.update_id::text, '-') || ' ' || coalesce(b.is_late::text, '-') as key
     from public.daily_update_board((now() at time zone 'Asia/Kolkata')::date - 2, (now() at time zone 'Asia/Kolkata')::date) b$$,
   $$select p.id || ' ' || d::date || ' ' || coalesce(case when u.submitted_at is not null then u.id::text end, '-') || ' ' || coalesce(u.is_late::text, '-') as key
     from public.people p cross join generate_series(private.today() - 2, private.today(), interval '1 day') d
     left join public.daily_updates u on u.person_id = p.id and u.work_date = d::date
     where p.daily_update_required and p.employment_status in ('active', 'onboarding', 'on_leave', 'notice') and public.current_person_id() is not null
       and (public.my_role() = 'hr' or public.can_see_person_work(p.id))$$);

-- Everything one caller reads, by the policies (as that caller) or by the functions (as the owner, who has no policy).
create function pg_temp.reads(p_uid uuid, p_policies boolean) returns table (tbl text, key text) language plpgsql as $$
declare q text;
begin
  select string_agg(case when p_policies then format('select %L as tbl, (%s)::text as key from public.%I t', w.tbl, w.key, w.tbl)
                         else format('select %L, (%s)::text from public.%I t where %s', w.tbl, w.key, w.tbl, w.cond) end, ' union all ')
    into q from was w;
  select q || string_agg(format(' union all select %L, x.key from (%s) x', o.tbl, case when p_policies then o.now_sql else o.was_sql end), '') into q from was_other o;
  perform set_config('request.jwt.claims', case when p_uid is null then '' else json_build_object('sub', p_uid, 'role', 'authenticated')::text end, true);
  if p_policies then
    execute 'set local role authenticated';
  end if;
  return query execute q;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;
create temp table answers (round int, n int, tbl text, key text, now boolean, was boolean) on commit drop;
create function pg_temp.compare(p_round int, p_up_to int) returns void language plpgsql as $$
declare w record;
begin
  for w in select * from who where who.n <= p_up_to order by who.n loop
    insert into answers
    select p_round, w.n, coalesce(a.tbl, b.tbl), coalesce(a.key, b.key), a.key is not null, b.key is not null
    from (select r.tbl, r.key from pg_temp.reads(w.uid, true) r) a full join (select r.tbl, r.key from pg_temp.reads(w.uid, false) r) b on a.tbl = b.tbl and a.key = b.key;
  end loop;
end $$;
do $$ begin perform pg_temp.compare(1, 99); end $$;

-- The second round, for the 14 roles: each also has a unit, a department, a brand and a project, a place in a brand's team and
-- in a project, covers for the Digital Marketing Head and for a Team Lead, and is asked to look after one person.
set local session_replication_role = replica;
insert into public.access_grants (id, person_id, scope_type, scope_id)
select pg_temp.id('g2' || x.t, w.n), w.uid, x.t::public.scope_type, x.s
from who w cross join lateral (values ('unit', pg_temp.pick((select un from l), 'u2', w.n)), ('department', pg_temp.pick((select de from l), 'd2', w.n)),
                                      ('brand', pg_temp.pick((select br from l), 'b2', w.n)), ('project', pg_temp.id('pr', 1 + w.n % 14))) x(t, s) where w.n <= 14;
insert into public.brand_members (id, brand_id, person_id, role_on_brand, from_date)
select pg_temp.id('m2', w.n), pg_temp.id('b', 1 + w.n % 5), w.uid, 'executor', '2026-01-01' from who w where w.n <= 14 on conflict do nothing;
insert into public.project_members (id, project_id, person_id) select pg_temp.id('pm2', w.n), pg_temp.id('pr', 1 + (w.n * 5) % 14), w.uid from who w where w.n <= 14 on conflict do nothing;
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers)
select pg_temp.id('d2' || f.k, w.n), f.id, w.uid, private.today(), private.today(), '{approvals,alerts}'
from who w cross join (values (1, 'a0000000-0000-4000-8000-000000000003'::uuid), (2, 'a0000000-0000-4000-8000-000000000009')) f(k, id) where w.n <= 14 and w.uid <> f.id;
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status)
select pg_temp.id('below', w.n), 't91.below' || w.n || '@kigantoglobal.test', 'Below ' || w.n, 'employee', p.unit_id, p.department_id, w.uid, 'active'
from who w join public.people p on p.id = w.uid where w.n <= 14;
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, due_at)
select pg_temp.id('t2', w.n), 'T91-B' || w.n, 'T91 task below', pg_temp.dept('finance'), w.uid, pg_temp.id('below', w.n), now() from who w where w.n <= 14;
insert into public.blockers (id, task_id, raised_by, status) select pg_temp.id('bl2', w.n), pg_temp.id('t2', w.n), pg_temp.id('below', w.n), 'open' from who w where w.n <= 14;
insert into public.daily_updates (id, person_id, work_date) select pg_temp.id('du2', w.n), pg_temp.id('below', w.n), private.today() from who w where w.n <= 14;
set local session_replication_role = origin;
do $$ begin perform pg_temp.compare(2, 14); end $$;

-- =====================================================================================================
-- The answers
-- =====================================================================================================
create function pg_temp.differs(p_tbl text) returns setof text language sql stable as $$
  select format('round %s, %s: %s %s', a.round, w.who, case when a.now then 'reads now, not before:' else 'read before, not now:' end, a.key)
  from answers a join who w using (n) where a.tbl = p_tbl and a.now <> a.was order by 1 limit 20 $$;
select is_empty(format('select pg_temp.differs(%L)', x.tbl), x.tbl || ': everybody reads the rows they read before, no more and no less')
from (select w.tbl, w.n from was w union all select o.tbl, 100 from was_other o) x order by x.n, x.tbl;

-- The comparison means something: somebody reads rows of each table, somebody signed in does not read all of them, and those
-- without access read nothing.
select is_empty(
  $$ select w.tbl from (select tbl from was union all select tbl from was_other) w
     where not exists (select 1 from answers a where a.tbl = w.tbl and a.now)
        or (select max(x.c) = min(x.c) from (select h.n, (select count(*) from answers a where a.tbl = w.tbl and a.n = h.n and a.round = 1 and a.now) as c from who h where h.n <= 14) x) $$,
  'each table is read by somebody, and not by all of the 14 alike');
select is(
  (select array_agg(w.who order by w.who) from who w where not exists (select 1 from answers a where a.n = w.n and a.now)),
  array['business_head (Banned)', 'digital_marketing_head (Left)', 'nobody', 'signed in without a person', 'team_lead (Last day was yesterday)'],
  'nothing at all for who left, whose last day has passed, who is banned, a sign-in without a person, and nobody');
select ok((select count(distinct (a.n, a.key)) filter (where a.round = 2) > count(distinct (a.n, a.key)) filter (where a.round = 1) from answers a where a.n <= 14 and a.now),
  'the grants, covers and places of the second round give the 14 more to read');

-- The places above the owner of an alert (reach_alert_posts), for every owner, with every department and none, and every kind of
-- place: owners without a department, departments without a lead, one lead of two departments, a head or lead who owns the alert.
create temp table place on commit drop as
select k.kind, o.id as owner_id, p.id as department_id, t.person
from unnest('{manager,team_lead,unit_head}'::text[]) k(kind) cross join public.people o cross join (select id from public.departments union all select null) p
cross join lateral unnest(alerts.targets(array[k.kind], o.id, p.id)) t(person);
create function pg_temp.posts_differ() returns setof text language plpgsql as $$
declare w record;
begin
  for w in select * from who order by n loop
    perform set_config('request.jwt.claims', case when w.uid is null then '' else json_build_object('sub', w.uid, 'role', 'authenticated')::text end, true);
    return query
      select w.who || ': ' || coalesce(a.key, b.key) || case when a.key is null then ' missing' else ' too much' end
      from (select x.key from private.reach_alert_posts() x(key)) a
      full join (select p.kind || ':' || p.owner_id || ':' || coalesce(p.department_id::text, '') as key from place p where p.person = w.uid) b on a.key = b.key
      where a.key is null or b.key is null;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end $$;
select is_empty('select pg_temp.posts_differ()', 'the places above an owner are those alerts.targets finds, for every owner, department and kind of place');
-- Every rule at every level, for the 14, on the alert of one owner: the sets say what can_see_alert_reached says.
select is_empty($$ select code from public.alert_rules r where alerts.ladder(r.code) is distinct from (select l.ladder from alerts.ladders() l where l.code = r.code) $$,
  'alerts.ladders() gives each rule the ladder of alerts.ladder(code)');
create function pg_temp.steps_differ() returns setof text language plpgsql as $$
declare w record; v_steps text[]; v_posts text[]; v_owner uuid := pg_temp.id('p', 9); v_dept uuid := pg_temp.dept('studio');
begin
  for w in select * from who where n <= 14 order by n loop
    perform set_config('request.jwt.claims', json_build_object('sub', w.uid, 'role', 'authenticated')::text, true);
    v_steps := array(select private.reach_alert_steps());
    v_posts := array(select private.reach_alert_posts());
    return query
      select w.who || ': ' || r.code || ' ' || l || ' by set ' || s.v || ', by function ' || f.v
      from public.alert_rules r cross join generate_series(1, 3) l
      cross join lateral (select public.can_see_alert_reached(r.code, v_owner, v_dept, l) as v) f
      cross join lateral (select (v_owner <> w.uid and r.code || ':' || l || ':role' = any (v_steps))
                              or exists (select 1 from unnest('{manager,team_lead,unit_head}'::text[]) k
                                         where r.code || ':' || l || ':' || k = any (v_steps) and k || ':' || v_owner || ':' || v_dept = any (v_posts))
                              or (r.code || ':' || l || ':owner' = any (v_steps) and f.v) as v) s
      where s.v is distinct from f.v;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end $$;
select is_empty('select pg_temp.steps_differ()', 'every rule at every level reaches the 14 by the sets as by can_see_alert_reached');

select * from finish();
rollback;

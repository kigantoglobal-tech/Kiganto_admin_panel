-- P4-T10: the numbers of the home pages (20261226100000_33_home; docs/02 F1, docs/04 §2 and §3).
--   1  every tile, for every role that has it, equals a count written another way and asked of the tables as that person
--   2  the list behind each number holds exactly those records, page by page, and every record has a name
--   3  who has which tile, all 14 roles; nobody else gets a number, a 0 or a list
--   4  money: who sees an amount; amounts add up in paise; a missing amount or reading is said
--   5  a tile of a module without data is left out, and comes once there is a row
--   6  the departments and units side by side, home_kpis, and the delivery column of /brands
-- Fixtures are fictional and rolled back. Triggers are off while they are written: they are data, not steps.
begin;
select plan(61);

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create temp table users (n int primary key, who text not null, role text not null, id uuid not null) on commit drop;
insert into users select n, who, p.role::text, p.id
from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin}'::text[]) with ordinality u(who, n)
join public.people p on p.id = ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
create function pg_temp.u(p text) returns uuid language sql stable as $$ select id from pg_temp.users where who = p $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.unit(c text) returns uuid language sql stable as $$ select id from public.business_units where code = c $$;
create function pg_temp.svc(c text) returns uuid language sql stable as $$ select id from public.services where code = c $$;
create function pg_temp.b(n int) returns uuid language sql immutable as $$ select ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.x(n int) returns uuid language sql immutable as $$ select ('41000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.d(days int) returns date language sql stable as $$ select work.local_date(now()) + days $$;
create function pg_temp.at(days int, t time default '12:00') returns timestamptz language sql stable as $$ select (work.local_date(now()) + days + t) at time zone 'Asia/Kolkata' $$;

create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.values_of(q text) returns text language sql as $$
  select string_agg(coalesce(pg_temp.val(u.id, q), '-'), ' ' order by u.n) from pg_temp.users u $$;

-- =====================================================================================================
-- Fixtures: something for every tile and key
-- =====================================================================================================
do $$
declare
  t text;
begin
  foreach t in array '{tasks,alerts,brands,contracts,contract_services,sows,sow_items,monthly_deliverables,opportunities,opportunity_stage_history,calls,proposals,invoices,payments,projects,milestones,blockers,handoffs,decisions,department_summaries,meetings,meeting_participants,ad_accounts,content_items,studio_items,budget_plans,client_issues,client_reports,leave_requests,hr_requests,joiner_setups,setup_requests,access_requests,employee_onboarding_items,requisitions,candidates,interviews,performance_reviews,threads,incidents,departments,people}'::text[] loop
    execute format('alter table public.%I disable trigger user', t);
  end loop;
end $$;

-- Departments with a Team Lead: social media (tl). Its summary of this week is in, late; ads' lead is a second Team Lead without one.
update public.departments set created_at = now() - interval '60 days';
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on, exit_on, probation_ends_on,
                           daily_update_required, capacity_points_per_week, first_sign_in_at, created_at)
values (pg_temp.x(1), 'home.adslead@kigantoglobal.test', 'Home Adslead', 'team_lead', pg_temp.unit('agency'), pg_temp.dept('performance_ads'), pg_temp.u('dmh'), 'notice', pg_temp.d(-300), pg_temp.d(12), null, true, 20, now(), now() - interval '200 days'),
       (pg_temp.x(2), 'home.new@kigantoglobal.test', 'Home New', 'employee', pg_temp.unit('agency'), pg_temp.dept('performance_ads'), pg_temp.x(1), 'onboarding', pg_temp.d(-2), null, pg_temp.d(20), true, null, null, now() - interval '3 days'),
       (pg_temp.x(3), 'home.left@kigantoglobal.test', 'Home Left', 'employee', pg_temp.unit('studio'), pg_temp.dept('studio'), pg_temp.u('oh'), 'exited', pg_temp.d(-300), pg_temp.d(-3), null, true, 20, now(), now() - interval '200 days'),
       (pg_temp.x(4), 'home.away@kigantoglobal.test', 'Home Away', 'employee', pg_temp.unit('studio'), null, pg_temp.u('tl'), 'on_leave', pg_temp.d(-300), pg_temp.d(9), null, true, 10, now(), now() - interval '200 days');
-- Whoever signed in here did so long ago: nothing is owed before that day (43_first_days).
update public.people set first_sign_in_at = '2020-01-01' where first_sign_in_at is not null;
update public.departments set lead_person_id = pg_temp.x(1) where code = 'performance_ads';
-- Everybody works on whatever day this runs.
update public.people set working_days = '{1,2,3,4,5,6,7}';
insert into public.department_summaries (department_id, week_start, submitted_by, submitted_at, is_late)
values (pg_temp.dept('social_media'), private.this_monday(), pg_temp.u('tl'), now() - interval '1 minute', true);

-- Work. Overdue, due, waiting for review, in units and departments, heavy enough to be over capacity.
insert into public.tasks (id, key, title, department_id, unit_id, brand_id, assigned_by, assignee_id, reviewer_id, status, due_at, submitted_at, effort)
select pg_temp.x(100 + n), 'KG-41' || lpad(n::text, 2, '0'), 'Home fixture ' || n, pg_temp.dept(d), pg_temp.unit(u), pg_temp.b(b), pg_temp.u('bh'), pg_temp.u(a), pg_temp.u(r), s::public.task_status, due, sub, 'xl'
from (values
  (1, 'social_media', 'agency', 1, 'emp', 'tl', 'in_progress', now() - interval '2 days', null::timestamptz),
  (2, 'social_media', 'agency', 1, 'emp', 'tl', 'submitted', now() - interval '1 day', now() - interval '3 hours'),
  (3, 'studio', 'studio', 1, 'emp', 'oh', 'under_review', now() + interval '3 days', now() - interval '5 hours'),
  (4, 'tech', 'tech', null, 'emp', 'oh', 'assigned', now() - interval '9 days', null),
  (5, 'ai', 'ai_studio', 2, 'tl', 'dmh', 'blocked', now() - interval '1 hour', null),
  (6, 'hr', 'shared', null, 'hr', 'bh', 'assigned', now() - interval '1 day', null),
  (7, 'social_media', 'agency', 1, 'tl', 'dmh', 'approved', now() - interval '4 days', null),
  (8, 'social_media', 'agency', 1, 'founder', 'bh', 'assigned', pg_temp.at(1, '00:00') - interval '1 millisecond', null),
  (9, 'social_media', 'agency', 1, 'bh', null, 'assigned', now() - interval '3 hours', null),
  (10, 'social_media', 'agency', 1, 'oh', null, 'submitted', now() + interval '1 day', now() - interval '1 hour'),
  -- One names a reviewer whom the database lets decide no task, one the Founder, who may (P2-T11).
  (11, 'social_media', 'agency', 1, 'emp', 'hos', 'submitted', now() + interval '20 days', now()),
  (12, 'social_media', 'agency', 1, 'emp', 'founder', 'submitted', now() + interval '20 days', now())) v(n, d, u, b, a, r, s, due, sub);
insert into public.blockers (id, task_id, project_id, raised_by, owner_id, impact, severity, status, created_at)
select pg_temp.x(120 + n), t, null, pg_temp.u('emp'), pg_temp.u(o), 'Home fixture', 'high', s::public.blocker_status, pg_temp.at(-age)
from (values (1, pg_temp.x(101), 'tl', 'open', 2), (2, pg_temp.x(102), 'tl', 'open', 3), (3, pg_temp.x(103), 'oh', 'open', 7),
             (4, pg_temp.x(104), 'oh', 'open', 8), (5, pg_temp.x(104), 'oh', 'resolved', 9)) v(n, t, o, s, age);
insert into public.handoffs (id, from_department_id, to_department_id, requested_by, due_on, status, created_at)
values (pg_temp.x(131), pg_temp.dept('studio'), pg_temp.dept('social_media'), pg_temp.u('emp'), pg_temp.d(-1), 'requested', now() - interval '2 days'),
       (pg_temp.x(132), pg_temp.dept('social_media'), pg_temp.dept('studio'), pg_temp.u('emp'), pg_temp.d(0), 'requested', now() - interval '1 day'),
       (pg_temp.x(133), pg_temp.dept('social_media'), pg_temp.dept('tech'), pg_temp.u('emp'), pg_temp.d(-3), 'accepted', now() - interval '6 days'),
       (pg_temp.x(134), pg_temp.dept('social_media'), pg_temp.dept('tech'), pg_temp.u('emp'), pg_temp.d(-3), 'done', now() - interval '6 days'),
       -- The Team Lead asked for it, so they do not accept it for their own department.
       (pg_temp.x(135), pg_temp.dept('studio'), pg_temp.dept('social_media'), pg_temp.u('tl'), pg_temp.d(2), 'requested', now() - interval '1 day');
insert into public.decisions (id, title, owner_id, decider_id, required_by, status, decided_at)
values (pg_temp.x(141), 'Home decision late', pg_temp.u('dmh'), pg_temp.u('founder'), pg_temp.d(-1), 'open', null),
       (pg_temp.x(142), 'Home decision today', pg_temp.u('am'), pg_temp.u('founder'), pg_temp.d(0), 'open', null),
       (pg_temp.x(143), 'Home decision of the Business Head', pg_temp.u('oh'), pg_temp.u('bh'), pg_temp.d(-4), 'open', null),
       (pg_temp.x(144), 'Home decision made', pg_temp.u('tl'), pg_temp.u('bh'), pg_temp.d(-4), 'decided', now() - interval '2 days'),
       (pg_temp.x(145), 'Home decision made long ago', pg_temp.u('tl'), pg_temp.u('bh'), pg_temp.d(-40), 'decided', now() - interval '30 days');
insert into public.threads (id, record_type, record_id, page_key, record_label, type, assignee_id, due_at, status, created_by)
select pg_temp.x(150 + n), 'task', pg_temp.x(101), 'tasks', 'KG-4101', 'question', pg_temp.u(a), due, s::public.thread_status, pg_temp.u('dmh')
from (values (1, 'emp', now() - interval '1 hour', 'open'), (2, 'emp', now() + interval '1 day', 'reopened'), (3, 'emp', now() - interval '1 hour', 'answered'),
             (4, 'tl', now() + interval '2 days', 'open')) v(n, a, due, s);
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, status)
values (pg_temp.x(161), 'internal', 'Home meeting now', now() - interval '10 minutes', now() + interval '1 minute', pg_temp.u('tl'), 'scheduled'),
       (pg_temp.x(162), 'internal', 'Home meeting later', now() + interval '3 days', now() + interval '73 hours', pg_temp.u('tl'), 'scheduled'),
       (pg_temp.x(163), 'internal', 'Home meeting called off', now() + interval '3 days', now() + interval '73 hours', pg_temp.u('tl'), 'cancelled'),
       (pg_temp.x(164), 'internal', 'Home meeting next month', now() + interval '20 days', now() + interval '481 hours', pg_temp.u('tl'), 'scheduled'),
       (pg_temp.x(165), 'interview', 'Interview: designer', now() + interval '2 days', now() + interval '49 hours', pg_temp.u('talent'), 'scheduled');
insert into public.meeting_participants (meeting_id, person_id, response) values
  (pg_temp.x(161), pg_temp.u('emp'), 'accepted'), (pg_temp.x(162), pg_temp.u('emp'), 'declined'), (pg_temp.x(162), pg_temp.u('hr'), 'needs_action');

-- Brands: one more than the seed has, never reviewed, for the Studio; the red one turned red yesterday.
insert into public.brands (id, slug, name, kind, status, account_manager_id) values (pg_temp.x(201), 'home-brand', 'Home Brand', 'client', 'active', pg_temp.u('bh'));
update public.brands set health = 'red', health_updated_at = now() - interval '1 day', health_since = now() - interval '1 day' where id = pg_temp.b(4);
update public.brands set health = 'green', health_updated_at = now() - interval '9 days', health_since = now() - interval '90 days' where id = pg_temp.b(1);
update public.brands set health = 'amber', health_updated_at = now() - interval '7 days', health_since = now() - interval '30 days' where id = pg_temp.b(2);
insert into public.contracts (id, brand_id, number, pricing_model, status, start_on, end_on, renewal_on, signed_on, monthly_fee, one_time_fee)
values (pg_temp.x(211), pg_temp.b(1), 'H-1', 'retainer', 'active', pg_temp.d(-90), null, pg_temp.d(30), pg_temp.d(-95), 30000000, null),
       (pg_temp.x(212), pg_temp.b(2), 'H-2', 'project', 'active', pg_temp.d(-5), null, pg_temp.d(-2), pg_temp.d(-6), null, 9000000),
       (pg_temp.x(213), pg_temp.x(201), 'H-3', 'retainer', 'active', pg_temp.d(-30), null, pg_temp.d(31), pg_temp.d(-31), null, null),
       (pg_temp.x(214), pg_temp.b(4), 'H-4', 'retainer', 'active', pg_temp.d(-30), null, null, null, 5000000, null),
       (pg_temp.x(215), pg_temp.b(4), 'H-5', 'retainer', 'ended', pg_temp.d(-400), pg_temp.d(-1), null, null, 7700000, null),
       (pg_temp.x(216), pg_temp.b(6), 'H-6', 'retainer', 'active', pg_temp.d(-30), null, pg_temp.d(3), pg_temp.d(-1), 9999900, null),
       (pg_temp.x(217), pg_temp.b(1), 'H-7', 'retainer', 'draft', pg_temp.d(-30), null, null, null, 8800000, null),
       -- The fee is on the contract: Rs 3,00,000 and two lines without a fee; Rs 5,00,000 and one line of Rs 1,00,000;
       -- one unit with a line from tomorrow and one until yesterday; a line that starts today and one that ends today.
       (pg_temp.x(801), pg_temp.b(4), 'H-8', 'retainer', 'active', pg_temp.d(-30), null, null, null, 30000000, null),
       (pg_temp.x(802), pg_temp.b(2), 'H-9', 'retainer', 'active', pg_temp.d(-30), null, null, null, 50000000, null),
       (pg_temp.x(803), pg_temp.b(1), 'H-10', 'retainer', 'active', pg_temp.d(-30), null, null, null, 20000000, null),
       (pg_temp.x(804), pg_temp.b(1), 'H-11', 'retainer', 'active', pg_temp.d(-30), null, null, null, 8000000, null);
insert into public.contract_services (id, contract_id, service_id, monthly_fee, one_time_fee, start_on, end_on)
values (pg_temp.x(221), pg_temp.x(211), pg_temp.svc('social_media'), 10000001, null, null, null),
       (pg_temp.x(222), pg_temp.x(211), pg_temp.svc('video_production'), 20000000, null, null, null),
       (pg_temp.x(223), pg_temp.x(211), pg_temp.svc('seo_ai_search'), 4000000, null, null, pg_temp.d(-1)),
       (pg_temp.x(224), pg_temp.x(212), pg_temp.svc('web_development'), null, 9000000, null, null),
       (pg_temp.x(225), pg_temp.x(213), pg_temp.svc('video_production'), null, null, null, null),
       (pg_temp.x(226), pg_temp.x(216), pg_temp.svc('social_media'), 9999900, null, null, null),
       (pg_temp.x(227), pg_temp.x(217), pg_temp.svc('social_media'), 8800000, null, null, null),
       (pg_temp.x(228), pg_temp.x(212), pg_temp.svc('ai_agents'), 1000000, null, null, null),
       (pg_temp.x(811), pg_temp.x(801), pg_temp.svc('social_media'), null, null, null, null),
       (pg_temp.x(812), pg_temp.x(801), pg_temp.svc('video_production'), null, null, null, null),
       (pg_temp.x(813), pg_temp.x(802), pg_temp.svc('social_media'), 10000000, null, null, null),
       (pg_temp.x(814), pg_temp.x(802), pg_temp.svc('ai_agents'), null, 500, null, null),
       (pg_temp.x(815), pg_temp.x(803), pg_temp.svc('social_media'), 5000000, null, null, null),
       (pg_temp.x(816), pg_temp.x(803), pg_temp.svc('video_production'), 4000000, null, pg_temp.d(1), null),
       (pg_temp.x(817), pg_temp.x(803), pg_temp.svc('photography'), 3000000, null, null, pg_temp.d(-1)),
       (pg_temp.x(818), pg_temp.x(804), pg_temp.svc('video_production'), 6000000, null, pg_temp.d(0), null),
       (pg_temp.x(819), pg_temp.x(804), pg_temp.svc('social_media'), 1000000, null, null, pg_temp.d(0));

-- A signed SOW with four lines of this month, and SOWs that are not signed.
insert into public.sows (id, brand_id, opportunity_id, contract_id, version, status, start_on, signed_on, written_by, review_requested_at)
values (pg_temp.x(231), pg_temp.b(1), null, null, 401, 'signed', pg_temp.d(-90), pg_temp.d(-90), pg_temp.u('am'), null),
       (pg_temp.x(232), pg_temp.b(2), null, null, 402, 'in_review', null, null, pg_temp.u('am'), now() - interval '4 days'),
       (pg_temp.x(233), pg_temp.b(3), null, null, 403, 'draft', null, null, pg_temp.u('am'), null),
       (pg_temp.x(234), pg_temp.b(4), null, null, 404, 'sent', null, null, pg_temp.u('am'), null),
       (pg_temp.x(235), pg_temp.b(4), null, null, 405, 'approved', null, null, pg_temp.u('am'), null);
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, unit)
select pg_temp.x(240 + n), pg_temp.x(231), pg_temp.svc('social_media'), 'Home line ' || n, 1000, 'posts' from generate_series(1, 5) n;
insert into public.monthly_deliverables (id, brand_id, sow_item_id, month, planned_qty, delivered_qty)
select pg_temp.x(250 + n), pg_temp.b(1), pg_temp.x(240 + n), date_trunc('month', pg_temp.d(0))::date, p, q
from (values (1, 1000, 1000), (2, 1000, 1), (3, 1000, null), (4, 0, 0), (5, 1000, 999)) v(n, p, q);
insert into public.client_issues (id, brand_id, raised_on, summary, severity, owner_id, due_at, status)
values (pg_temp.x(261), pg_temp.b(1), now() - interval '2 days', 'Home issue late', 'high', pg_temp.u('am'), now() - interval '1 day', 'open'),
       (pg_temp.x(262), pg_temp.b(2), now(), 'Home issue open', 'low', pg_temp.u('am'), now() + interval '1 day', 'open'),
       (pg_temp.x(263), pg_temp.b(2), now() - interval '2 days', 'Home issue answered', 'low', pg_temp.u('am'), now() - interval '1 day', 'responded'),
       (pg_temp.x(264), pg_temp.b(2), now() - interval '2 days', 'Home issue solved', 'low', pg_temp.u('am'), now() - interval '1 day', 'resolved');
insert into public.budget_plans (id, brand_id, month, total, splits, status, approved_by, approved_at)
values (pg_temp.x(271), pg_temp.b(1), date_trunc('month', pg_temp.d(0))::date, 100, '[]', 'draft', null, null),
       (pg_temp.x(272), pg_temp.b(2), date_trunc('month', pg_temp.d(0))::date, 100, '[]', 'approved', pg_temp.u('am'), now()),
       (pg_temp.x(273), pg_temp.b(2), date_trunc('month', pg_temp.d(-40))::date, 100, '[]', 'draft', null, null);
-- Ads: over, near, within, no cap, not read, not connected, archived.
insert into public.ad_accounts (id, brand_id, platform, external_id, name, currency, connection_status, daily_cap, last_synced_at, archived_at)
select pg_temp.x(280 + n), pg_temp.b(1), 'meta', '41' || n, 'Home account ' || n, 'INR', c::public.connection_status, cap, now() - sync, arch
from (values (1, 'connected', 100000, interval '5 minutes', null::timestamptz), (2, 'connected', 100000, interval '5 minutes', null), (3, 'connected', 100000, interval '5 minutes', null),
             (4, 'connected', null, interval '5 minutes', null), (5, 'connected', 100000, interval '4 hours', null), (6, 'token_expired', 100000, interval '5 minutes', null),
             (7, 'connected', 100000, interval '5 minutes', now())) v(n, c, cap, sync, arch);
insert into public.ad_spend_intraday (ad_account_id, captured_at, spend_today)
select pg_temp.x(280 + n), greatest(now() - interval '5 minutes', pg_temp.at(0, '00:00')), s from (values (1, 100000), (2, 99999), (3, 84999), (4, 10), (5, 999999), (6, 999999), (7, 999999)) v(n, s);

-- Projects, milestones, an incident, studio and content waiting for quality control.
insert into public.projects (id, code, name, kind, unit_id, department_id, owner_id, brand_id, status, approver_id, waiting_since)
values (pg_temp.x(301), 'HOME-1', 'Home project', 'website', pg_temp.unit('tech'), pg_temp.dept('tech'), pg_temp.u('emp'), pg_temp.b(1), 'build', null, null),
       (pg_temp.x(302), 'HOME-2', 'Home proposal', 'ai_agent', pg_temp.unit('tech'), pg_temp.dept('tech'), pg_temp.u('emp'), null, 'awaiting_approval', pg_temp.u('oh'), now() - interval '2 days'),
       (pg_temp.x(303), 'HOME-3', 'Home proposal without an approver', 'ai_agent', pg_temp.unit('tech'), pg_temp.dept('tech'), pg_temp.u('emp'), null, 'awaiting_approval', null, now()),
       -- Owned by the Team Lead and without a brand: only the head of the unit and the Business Head accept its milestone.
       (pg_temp.x(304), 'HOME-4', 'Home project of the lead', 'campaign', pg_temp.unit('agency'), pg_temp.dept('social_media'), pg_temp.u('tl'), null, 'active', null, null);
insert into public.milestones (id, project_id, name, due_on, status, accept_barred_ids)
values (pg_temp.x(311), pg_temp.x(301), 'Home milestone missed', pg_temp.d(-2), 'in_progress', null),
       (pg_temp.x(312), pg_temp.x(301), 'Home milestone handed in', pg_temp.d(4), 'submitted', array[pg_temp.u('emp')]),
       (pg_temp.x(313), pg_temp.x(301), 'Home milestone accepted', pg_temp.d(-2), 'accepted', null),
       (pg_temp.x(314), pg_temp.x(304), 'Home milestone of the lead', pg_temp.d(5), 'submitted', array[pg_temp.u('tl')]);
insert into public.incidents (id, project_id, severity, started_at) values (pg_temp.x(321), pg_temp.x(301), 'critical', now() - interval '1 day'), (pg_temp.x(322), pg_temp.x(301), 'low', now());
insert into public.studio_items (id, brand_id, type, title, owner_id, due_on, stage)
values (pg_temp.x(331), pg_temp.b(1), 'video', 'Home video', pg_temp.u('emp'), pg_temp.d(1), 'internal_review'), (pg_temp.x(332), pg_temp.b(1), 'video', 'Home cut', pg_temp.u('emp'), pg_temp.d(1), 'edit');
insert into public.content_items (id, brand_id, format, title, planned_publish_at, owner_id, status)
values (pg_temp.x(333), pg_temp.b(1), 'post', 'Home post', now() + interval '1 day', pg_temp.u('emp'), 'internal_review');

-- Sales: a deal won, one lost, one without a value, one that names no service, one for the Tech unit won without a SOW; a duplicate that counts nowhere.
insert into public.opportunities (id, code, company_name, source, stage, stage_entered_at, services_interested, expected_monthly_value, owner_id, account_manager_id, won_at, follow_up_on, next_action_due_on, duplicate_of, created_at)
select pg_temp.x(400 + n), 'OPP-41' || lpad(n::text, 2, '0'), 'Home deal ' || n, 'other', s::public.opp_stage, now() - interval '9 days', svc, v, pg_temp.u(o), pg_temp.u(m), won, f, nx, dup, now() - interval '10 days'
from (values
  (1, 'sow', '{web_development}'::text[], 2500000::bigint, 'exec', 'am', now() - interval '1 day', null::date, null::date, null::uuid),
  (2, 'proposal', '{web_development,ai_agents}', 1100001, 'exec', 'am', null, pg_temp.d(-1), pg_temp.d(5), null),
  (3, 'c1', '{}', null, 'exec', null, null, pg_temp.d(0), null, null),
  (4, 'lost', '{social_media}', 700, 'exec', null, null, pg_temp.d(-1), null, null),
  (5, 'lead', '{social_media}', 500, null, null, null, null, null, null),
  (6, 'lead', '{social_media}', 999999999, 'exec', null, null, pg_temp.d(-1), null, pg_temp.x(405)),
  (7, 'lead', '{social_media}', 600, 'exec', null, null, null, pg_temp.d(-3), null),
  -- Paid and still in stage payment: won, so no longer in the pipeline of a unit. Two lost ones that do not count: 7 days ago, and an internal brand's.
  (8, 'payment', '{web_development}', 77000, 'exec', null, now() - interval '1 hour', null, null, null),
  (9, 'lost', '{social_media}', 88000, 'exec', null, null, null, null, null),
  (10, 'lost', '{social_media}', 99000, 'exec', null, null, null, null, null)) v(n, s, svc, v, o, m, won, f, nx, dup);
insert into public.opportunity_stage_history (opportunity_id, from_stage, to_stage, changed_at) values (pg_temp.x(404), 'c1', 'lost', now() - interval '3 days'),
  (pg_temp.x(409), 'c1', 'lost', pg_temp.at(-7, '23:59:59')), (pg_temp.x(410), 'c1', 'lost', now() - interval '1 day');
update public.opportunities set brand_id = pg_temp.b(6) where id = pg_temp.x(410);
insert into public.calls (id, opportunity_id, kind, status, scheduled_at, owner_id)
values (pg_temp.x(411), pg_temp.x(402), 'c1', 'scheduled', now() + interval '1 day', null), (pg_temp.x(412), pg_temp.x(402), 'c2', 'scheduled', now() + interval '9 days', null),
       (pg_temp.x(413), pg_temp.x(402), 'c1', 'scheduled', now() - interval '1 minute', pg_temp.u('exec')), (pg_temp.x(414), pg_temp.x(402), 'c1', 'completed', now() - interval '1 day', null),
       (pg_temp.x(415), pg_temp.x(402), 'c1', 'rescheduled', now() + interval '2 days', pg_temp.u('am'));
insert into public.proposals (id, opportunity_id, version, status, prepared_by, sent_at, follow_up_due_on)
values (pg_temp.x(421), pg_temp.x(402), 1, 'sent', pg_temp.u('am'), now() - interval '5 days', pg_temp.d(-1)), (pg_temp.x(422), pg_temp.x(403), 1, 'sent', pg_temp.u('exec'), now(), pg_temp.d(3)),
       (pg_temp.x(423), pg_temp.x(404), 1, 'sent', pg_temp.u('exec'), now(), pg_temp.d(-3)), (pg_temp.x(424), pg_temp.x(402), 2, 'drafting', pg_temp.u('am'), null, null);

-- Billing: overdue and part paid, not due, without a total, a credit note, an internal brand's; payments this month, one cancelled.
insert into public.invoices (id, brand_id, contract_id, kind, number, period_month, due_on, amount, gst, total, status, paid_on)
values (pg_temp.x(431), pg_temp.b(1), pg_temp.x(211), 'tax_invoice', 'H-INV-1', date_trunc('month', pg_temp.d(-40))::date, pg_temp.d(-20), 1000000, 180000, 1180000, 'partially_paid', null),
       (pg_temp.x(432), pg_temp.b(2), null, 'pro_forma', 'H-INV-2', null, pg_temp.d(0), 500000, null, null, 'sent', null),
       (pg_temp.x(433), pg_temp.b(2), null, 'credit_note', 'H-INV-3', null, pg_temp.d(-3), 500000, 0, 500000, 'sent', null),
       (pg_temp.x(434), pg_temp.b(6), null, 'tax_invoice', 'H-INV-4', null, pg_temp.d(-3), 500000, 0, 500000, 'sent', null),
       (pg_temp.x(435), pg_temp.b(1), null, 'pro_forma', 'H-INV-5', null, pg_temp.d(-3), 500000, 0, 500000, 'paid', pg_temp.d(-2));
insert into public.payments (id, invoice_id, amount, tds, received_on, cancelled_at, cancel_reason)
values (pg_temp.x(441), pg_temp.x(431), 100000, 20000, pg_temp.d(0), null, null), (pg_temp.x(442), pg_temp.x(431), 50000, null, pg_temp.d(0), now(), 'Home fixture'),
       (pg_temp.x(443), pg_temp.x(431), 30000, null, pg_temp.d(-60), null, null);

-- People and hiring.
insert into public.access_requests (id, person_id, scope_type, scope_id, reason, status) values (pg_temp.x(501), pg_temp.u('emp'), 'brand', pg_temp.b(4), 'Home fixture', 'pending');
insert into public.setup_requests (id, person_id, kind, scope_id, approver_id, status)
values (pg_temp.x(502), pg_temp.x(2), 'brand_member', pg_temp.b(1), pg_temp.u('am'), 'pending');
insert into public.joiner_setups (id, work_email, full_name, role, manager_id, approver_id, status, joining_on, submitted_at)
values (pg_temp.x(503), 'home.j1@kigantoglobal.test', 'Home Joiner One', 'team_lead', pg_temp.u('dmh'), pg_temp.u('bh'), 'submitted', pg_temp.d(9), now() - interval '1 day'),
       (pg_temp.x(504), 'home.j2@kigantoglobal.test', 'Home Joiner Two', 'employee', pg_temp.u('tl'), null, 'draft', pg_temp.d(9), null);
insert into public.leave_requests (id, person_id, from_date, to_date, kind, status)
values (pg_temp.x(505), pg_temp.u('emp'), pg_temp.d(0), pg_temp.d(3), 'casual', 'pending'), (pg_temp.x(506), pg_temp.u('exec'), pg_temp.d(5), pg_temp.d(9), 'casual', 'pending'),
       (pg_temp.x(507), pg_temp.u('tl'), pg_temp.d(5), pg_temp.d(9), 'casual', 'approved');
insert into public.hr_requests (id, person_id, summary, status, due_at)
values (pg_temp.x(508), pg_temp.u('emp'), 'Home', 'open', now() - interval '1 hour'), (pg_temp.x(509), pg_temp.u('tl'), 'Home', 'in_progress', now() + interval '1 day'), (pg_temp.x(510), pg_temp.u('tl'), 'Home', 'resolved', now() - interval '1 day');
insert into public.employee_onboarding_items (id, person_id, item, due_on, done_at)
values (pg_temp.x(511), pg_temp.x(2), 'Laptop', pg_temp.d(-1), null), (pg_temp.x(512), pg_temp.x(2), 'Badge', pg_temp.d(0), null), (pg_temp.x(513), pg_temp.x(2), 'Email', pg_temp.d(-1), now()), (pg_temp.x(514), pg_temp.x(3), 'Old', pg_temp.d(-1), null);
insert into public.requisitions (id, department_id, role_title, requested_by, status)
values (pg_temp.x(521), pg_temp.dept('studio'), 'Designer', pg_temp.u('tl'), 'open'), (pg_temp.x(522), pg_temp.dept('social_media'), 'Editor', pg_temp.u('tl'), 'draft'), (pg_temp.x(523), pg_temp.dept('studio'), 'Old role', pg_temp.u('tl'), 'filled');
insert into public.candidates (id, requisition_id, name, stage, stage_at, owner_id)
values (pg_temp.x(531), pg_temp.x(521), 'Home Candidate One', 'interview', now(), pg_temp.u('talent')), (pg_temp.x(532), pg_temp.x(521), 'Home Candidate Two', 'sourced', now(), pg_temp.u('talent')),
       (pg_temp.x(533), pg_temp.x(521), 'Home Candidate Three', 'rejected', now(), null), (pg_temp.x(534), pg_temp.x(523), 'Home Candidate Four', 'offer', now(), null);
insert into public.interviews (id, candidate_id, wanted_by, meeting_id) values (pg_temp.x(541), pg_temp.x(531), pg_temp.d(2), pg_temp.x(165)), (pg_temp.x(542), pg_temp.x(532), pg_temp.d(3), null);

insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, department_id, owner_id, severity, title, detail, link_path, link_query, state)
select pg_temp.x(600 + n), 'task_overdue', 'home:' || n, 'task', pg_temp.x(101), pg_temp.dept(d), pg_temp.u(o), s::public.severity, 'Home alert ' || n, 'Fixture', '/tasks/KG-4101', case when n = 1 then 'tab=remarks' end, st::public.alert_state
from (values (1, 'social_media', 'emp', 'critical', 'open'), (2, 'social_media', 'tl', 'high', 'acknowledged'), (3, 'studio', 'oh', 'medium', 'snoozed'), (4, 'tech', 'emp', 'low', 'open'),
             (5, 'hr', 'hr', 'low', 'open'), (6, null, 'bh', 'high', 'open'), (7, 'ai', 'emp', 'low', 'resolved')) v(n, d, o, s, st);

-- =====================================================================================================
-- 1. Every tile equals an independent count
-- =====================================================================================================
-- q: (key, count) asked of the tables as the person, written from docs/04 §2 and not from the function. "me" stands for their id.
create temp table checks (tile text primary key, q text not null) on commit drop;
insert into checks values
('my-open', $q$select null, count(*) from public.tasks where assignee_id = me and status = any ('{draft,assigned,acknowledged,in_progress,blocked,submitted,under_review,changes_requested}')$q$),
('my-overdue', $q$select null, count(*) from public.tasks where assignee_id = me and now() > due_at and status = any ('{draft,assigned,acknowledged,in_progress,blocked,submitted,under_review,changes_requested}')$q$),
('my-due-today', $q$select null, count(*) from public.tasks where assignee_id = me and due_at >= now() and (due_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date and status not in ('approved', 'closed', 'cancelled')$q$),
('my-due-week', $q$select null, count(*) from public.tasks where assignee_id = me and (due_at at time zone 'Asia/Kolkata')::date > (now() at time zone 'Asia/Kolkata')::date and date_trunc('week', due_at at time zone 'Asia/Kolkata') = date_trunc('week', now() at time zone 'Asia/Kolkata') and status not in ('approved', 'closed', 'cancelled')$q$),
('my-waiting-approval', $q$select null, count(*) from public.tasks where assignee_id = me and status in ('submitted', 'under_review')$q$),
('my-alerts', $q$select severity::text, count(*) from public.alerts where owner_id = me and resolved_at is null and state not in ('resolved', 'auto_resolved') group by 1$q$),
('my-remarks', $q$select case when due_at < now() then 'late' else 'waiting' end, count(*) from public.threads where assignee_id = me and status in ('open', 'reopened') group by 1$q$),
('my-meetings', $q$select case when (m.starts_at at time zone 'Asia/Kolkata')::date <= (now() at time zone 'Asia/Kolkata')::date then 'today' else 'later' end, count(*) from public.meetings m
   where coalesce(m.status, '') <> 'cancelled' and m.ends_at > now() and (m.starts_at at time zone 'Asia/Kolkata')::date < (now() at time zone 'Asia/Kolkata')::date + 7
     and (m.organizer_id = me or m.id in (select p.meeting_id from public.meeting_participants p where p.person_id = me and p.removed_at is null and coalesce(p.response::text, '') <> 'declined')) group by 1$q$),
('team-overdue', $q$select null, count(*) from public.tasks where assignee_id is distinct from me and due_at < now() and status not in ('approved', 'closed', 'cancelled')$q$),
('team-review', $q$select null, count(*) from public.tasks where assignee_id is distinct from me and status in ('submitted', 'under_review')$q$),
('blockers-age', $q$select case when d >= 8 then 'days_8_more' when d >= 3 then 'days_3_7' else 'days_0_2' end, count(*) from (select (now() at time zone 'Asia/Kolkata')::date - (created_at at time zone 'Asia/Kolkata')::date as d from public.blockers where status = 'open') x group by 1$q$),
('handoffs-requested', $q$select null, count(*) from public.handoffs where status = 'requested'$q$),
('handoffs-overdue', $q$select null, count(*) from public.handoffs where status not in ('declined', 'done') and due_on < (now() at time zone 'Asia/Kolkata')::date$q$),
('decisions-decider-overdue', $q$select null, count(*) from public.decisions where decider_id = me and status = 'open' and required_by < (now() at time zone 'Asia/Kolkata')::date$q$),
('decisions-others-overdue', $q$select null, count(*) from public.decisions where decider_id <> me and status = 'open' and required_by < (now() at time zone 'Asia/Kolkata')::date$q$),
('decisions-owner-overdue', $q$select null, count(*) from public.decisions where owner_id = me and status = 'open' and required_by < (now() at time zone 'Asia/Kolkata')::date$q$),
('board', $q$select status, count(*) from public.daily_update_board((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date) where person_id <> me and status not in ('off', 'leave', 'not_due') group by 1$q$),
('board-missing-7d', $q$select null, count(*) from public.daily_update_board((now() at time zone 'Asia/Kolkata')::date - 6, (now() at time zone 'Asia/Kolkata')::date) where person_id <> me and status = 'missing'$q$),
('weekly-summaries', $q$select case when s.is_late then 'late' when s.submitted_at is not null then 'submitted' when now() > work.weekly_summary_due(date_trunc('week', now() at time zone 'Asia/Kolkata')::date) then 'missing' else 'due' end, count(*)
   from public.departments d left join public.department_summaries s on s.department_id = d.id and s.submitted_at is not null and s.week_start = date_trunc('week', now() at time zone 'Asia/Kolkata')::date
   where d.lead_person_id in (select id from public.people where role = 'team_lead' and employment_status <> 'exited') and public.can_see_department_summary(d.id) group by 1$q$),
('capacity', $q$with p as (select id, capacity_points_per_week c from public.people where id <> me and id in (select private.reach_line_people()) and role in ('employee', 'team_lead') and employment_status <> 'exited'),
   l as (select p.id, p.c, coalesce((select sum(array_position('{xs,s,m,-,l,-,-,xl}'::text[], t.effort::text)) from public.tasks t where t.assignee_id = p.id and t.status in ('assigned', 'acknowledged', 'in_progress', 'blocked', 'submitted', 'under_review', 'changes_requested')), 0) pts from p)
   select case when coalesce(c, 0) = 0 then 'not_set' when round(100.0 * pts / c) > 120 then 'over' when round(100.0 * pts / c) > 100 then 'near' else 'room' end, count(*) from l group by 1$q$),
('qc-waiting', $q$select k, n from (select 'studio' k, count(*) n from public.studio_items where stage = 'internal_review' union all select 'content', count(*) from public.content_items where status = 'internal_review' and qc_passed_by is null) x where n > 0$q$),
('unit-overdue', $q$select case when u.code in ('management', 'shared') or u.code is null then 'other' else u.code end, count(*) from public.tasks t left join public.business_units u on u.id = t.unit_id where t.due_at < now() and t.status not in ('approved', 'closed', 'cancelled') group by 1$q$),
('unit-alerts', $q$select coalesce((select u.code from public.departments d join public.business_units u on u.id = d.unit_id where d.id = a.department_id and u.code not in ('management', 'shared')), 'other') || ':' || a.severity, count(*) from public.alerts a where a.state not in ('resolved', 'auto_resolved') group by 1$q$),
('unit-brands', $q$select coalesce(c.code, 'other') || ':' || case when b.health_updated_at > now() - interval '8 days' then b.health::text else 'not_reviewed' end, count(distinct b.id) from public.brands b
   left join (select distinct k.brand_id, u.code from public.contracts k join public.contract_services_public l on l.contract_id = k.id join public.services s on s.id = l.service_id join public.business_units u on u.id = s.unit_id
              where k.status = 'active' and daterange(k.start_on, k.end_on, '[]') @> (now() at time zone 'Asia/Kolkata')::date and daterange(l.start_on, l.end_on, '[]') @> (now() at time zone 'Asia/Kolkata')::date) c on c.brand_id = b.id
   where b.kind = 'client' and b.status in ('active', 'notice') group by 1$q$),
('unit-pipeline', $q$select k, count(*) from (select o.id, unnest(case when u.codes is null then '{other}' else u.codes end) k from public.opportunities o left join lateral (select array_agg(distinct bu.code) codes from unnest(o.services_interested) i join public.services s on s.code = i join public.business_units bu on bu.id = s.unit_id) u on true
   where o.duplicate_of is null and o.won_at is null and o.stage < 'sow') x group by 1$q$),
('unit-revenue', $q$with k as (select c.id, c.monthly_fee from public.contracts_public c join public.brands b on b.id = c.brand_id where b.kind = 'client' and c.status = 'active' and daterange(c.start_on, c.end_on, '[]') @> (now() at time zone 'Asia/Kolkata')::date),
   l as (select l.contract_id, u.code, l.monthly_fee from public.contract_services_public l join public.services s on s.id = l.service_id join public.business_units u on u.id = s.unit_id where l.contract_id in (select id from k) and daterange(l.start_on, l.end_on, '[]') @> (now() at time zone 'Asia/Kolkata')::date)
   select code, count(*) from (select code from l union all
     select case when (select count(distinct code) from l where contract_id = k.id) = 1 then (select max(code) from l where contract_id = k.id) else 'other' end from k
     where k.id not in (select contract_id from l) or k.monthly_fee > (select sum(coalesce(monthly_fee, 0)) from l where contract_id = k.id)) x group by 1$q$),
('dept-overdue', $q$select d.code, count(*) from public.tasks t join public.departments d on d.id = t.department_id where t.due_at < now() and t.status not in ('approved', 'closed', 'cancelled') and d.unit_id in (select id from public.business_units where head_person_id = me union select id from public.business_units where code in ('agency', 'studio', 'ai_studio', 'tech') and exists (select 1 from public.people where id = me and role = 'operations_head')) group by 1$q$),
('dept-review', $q$select d.code, count(*) from public.tasks t join public.departments d on d.id = t.department_id where t.status in ('submitted', 'under_review') and d.unit_id in (select id from public.business_units where head_person_id = me union select id from public.business_units where code in ('agency', 'studio', 'ai_studio', 'tech') and exists (select 1 from public.people where id = me and role = 'operations_head')) group by 1$q$),
('dept-handoffs', $q$select d.code, count(*) from public.handoffs h join public.departments d on d.id = h.to_department_id where h.status = 'requested' and d.unit_id in (select id from public.business_units where head_person_id = me union select id from public.business_units where code in ('agency', 'studio', 'ai_studio', 'tech') and exists (select 1 from public.people where id = me and role = 'operations_head')) group by 1$q$),
('dept-alerts', $q$select d.code, count(*) from public.alerts a join public.departments d on d.id = a.department_id where a.state not in ('resolved', 'auto_resolved') and d.unit_id in (select id from public.business_units where head_person_id = me union select id from public.business_units where code in ('agency', 'studio', 'ai_studio', 'tech') and exists (select 1 from public.people where id = me and role = 'operations_head')) group by 1$q$),
('changes', $q$with t as (select ((now() at time zone 'Asia/Kolkata')::date - 6) as d0, (((now() at time zone 'Asia/Kolkata')::date - 6)::timestamp at time zone 'Asia/Kolkata') as t0) select k, n from (
   select 'brand_health' k, count(*) n from public.brands, t where kind = 'client' and health <> 'green' and status <> 'churned' and health_since >= t0
   union all select 'deal_won', count(*) from public.opportunities, t where won_at >= t0
   union all select 'deal_lost', count(distinct h.opportunity_id) from public.opportunity_stage_history h join public.opportunities o on o.id = h.opportunity_id left join public.brands b on b.id = o.brand_id, t where b.kind is distinct from 'internal' and to_stage = 'lost' and o.stage = 'lost' and changed_at >= t0
   union all select 'contract_signed', count(*) from public.contracts c join public.brands b on b.id = c.brand_id, t where b.kind = 'client' and signed_on >= d0
   union all select 'contract_ended', count(*) from public.contracts c join public.brands b on b.id = c.brand_id, t where b.kind = 'client' and end_on >= d0 - 1 and end_on < d0 + 6
   union all select 'milestone_missed', count(*) from public.milestones, t where due_on >= d0 - 1 and due_on < d0 + 6 and status <> 'accepted'
   union all select 'incident', count(*) from public.incidents, t where started_at >= t0 and severity < 'medium'
   union all select 'decision_made', count(*) from public.decisions, t where decided_at >= t0
   union all select 'person_joined', count(*) from public.people, t where joined_on >= d0 and joined_on < d0 + 7
   union all select 'person_left', count(*) from public.people, t where exit_on >= d0 and exit_on < d0 + 7) x where n > 0$q$),
('brands-health', $q$select case when health_updated_at > now() - interval '8 days' then health::text else 'not_reviewed' end, count(*) from public.brands b where kind = 'client' and status not in ('paused', 'churned')
   and case public.my_role() when 'account_manager' then account_manager_id = me when 'digital_marketing_head' then id in (select c.brand_id from public.contract_services_public l join private.home_brand_units() c on true where c.unit_code = 'agency') else true end group by 1$q$),
('deliverables', $q$select case when d.behind then 'behind' when d.delivered_qty is null then 'not_counted' when d.planned_qty > 0 and d.delivered_qty + coalesce(d.correction_qty, 0) >= d.planned_qty then 'done' else 'open' end, count(*)
   from public.brands b cross join lateral public.brand_deliverables(b.id, 1) d where public.my_role() <> 'account_manager' or b.account_manager_id = me group by 1$q$),
('client-issues', $q$select case when i.status = 'open' and i.due_at < now() then 'late' when i.status = 'open' then 'open' else 'answered' end, count(*) from public.client_issues i where i.status not in ('resolved', 'cancelled') and (public.my_role() <> 'account_manager' or i.brand_id in (select id from public.brands where account_manager_id = me)) group by 1$q$),
('ad-spend', $q$select case when a.connection_status <> 'connected' then 'not_connected' when a.daily_cap is null then 'no_cap' when a.last_synced_at < now() - interval '3 hours' or i.s is null then 'not_read' when i.s >= a.daily_cap then 'over' when i.s * 100 >= a.daily_cap * 85 then 'near' else 'within' end, count(*)
   from public.ad_accounts a left join lateral (select max(spend_today) s from public.ad_spend_intraday where ad_account_id = a.id and (captured_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date) i on true where a.archived_at is null group by 1$q$),
('renewals', $q$select case when renewal_on < (now() at time zone 'Asia/Kolkata')::date then 'past' else 'soon' end, count(*) from public.contracts c join public.brands b on b.id = c.brand_id where b.kind = 'client' and c.status = 'active' and renewal_on < (now() at time zone 'Asia/Kolkata')::date + 31 group by 1$q$),
('pipeline', $q$select stage::text, count(*) from public.opportunities where stage < 'active' and duplicate_of is null group by 1$q$),
('calls-unowned', $q$select null, count(*) from public.calls where owner_id is null and opportunity_id is not null and status in ('scheduled', 'rescheduled') and (scheduled_at at time zone 'Asia/Kolkata')::date < (now() at time zone 'Asia/Kolkata')::date + 7$q$),
('my-calls', $q$select case when (scheduled_at at time zone 'Asia/Kolkata')::date <= (now() at time zone 'Asia/Kolkata')::date then 'today' else 'later' end, count(*) from public.calls where owner_id = me and status in ('scheduled', 'rescheduled') and (scheduled_at at time zone 'Asia/Kolkata')::date < (now() at time zone 'Asia/Kolkata')::date + 7 group by 1$q$),
('proposals-waiting', $q$select case when p.follow_up_due_on < (now() at time zone 'Asia/Kolkata')::date then 'follow_up_late' else 'waiting' end, count(*) from public.proposals p join public.opportunities o on o.id = p.opportunity_id where p.status = 'sent' and o.stage < 'lost' and o.duplicate_of is null group by 1$q$),
('sows-unsigned', $q$select status::text, count(*) from public.sows where status < 'signed' group by 1 union all select 'not_written', count(*) from public.opportunities where won_at is not null and stage in ('payment', 'sow') and id not in (select opportunity_id from public.sows where opportunity_id is not null) having count(*) > 0$q$),
('my-leads', $q$select case when stage = 'lead' and first_contacted_at is null then 'not_contacted' else 'in_work' end, count(*) from public.opportunities where owner_id = me and stage < 'active' and duplicate_of is null group by 1$q$),
('follow-ups', $q$select case when d < (now() at time zone 'Asia/Kolkata')::date then 'late' else 'today' end, count(*) from (select least(follow_up_on, next_action_due_on) d from public.opportunities where stage < 'active' and duplicate_of is null) x where d <= (now() at time zone 'Asia/Kolkata')::date group by 1$q$),
('leads-unrouted', $q$select null, count(*) from public.opportunities where owner_id is null and stage < 'c1' and duplicate_of is null and coalesce(qualification::text, '') <> 'disqualified'$q$),
('invoices-to-send', $q$select case when due_by < (now() at time zone 'Asia/Kolkata')::date then 'late' else 'due' end, count(*) from public.invoices_to_send(date_trunc('month', now() at time zone 'Asia/Kolkata')::date) group by 1$q$),
('invoices-unpaid', $q$select case when due_on < (now() at time zone 'Asia/Kolkata')::date then 'overdue' else 'not_due' end, count(*) from public.invoices i join public.brands b on b.id = i.brand_id where b.kind <> 'internal' and i.kind in ('pro_forma', 'tax_invoice') and i.status in ('sent', 'partially_paid') group by 1$q$),
('payments-month', $q$select null, count(*) from public.payments p join public.invoices i on i.id = p.invoice_id join public.brands b on b.id = i.brand_id where b.kind = 'client' and p.cancelled_at is null and date_trunc('month', p.received_on) = date_trunc('month', now() at time zone 'Asia/Kolkata')$q$),
('joiners', $q$select k, n from (select status::text k, count(*) n from public.joiner_setups where status in ('draft', 'submitted') group by 1 union all select 'onboarding', count(*) from public.people where employment_status = 'onboarding') x where n > 0$q$),
('joiner-items', $q$select case when due_on < (now() at time zone 'Asia/Kolkata')::date then 'late' else 'open' end, count(*) from public.employee_onboarding_items where done_at is null and person_id not in (select id from public.people where employment_status = 'exited') group by 1$q$),
('people-changes', $q$with p as (select employment_status, exit_on, probation_ends_on, (now() at time zone 'Asia/Kolkata')::date t from public.people where employment_status <> 'exited') select k, n from (select 'on_notice' k, count(*) n from p where employment_status = 'notice'
   union all select 'leaving', count(*) from p where employment_status <> 'notice' and exit_on >= t and exit_on <= t + 30 union all select 'probation', count(*) from p where probation_ends_on >= t and probation_ends_on <= t + 30
   union all select 'on_leave', count(*) from p where employment_status = 'on_leave') x where n > 0$q$),
('leave-waiting', $q$select case when from_date > (now() at time zone 'Asia/Kolkata')::date then 'waiting' else 'started' end, count(*) from public.leave_requests where status = 'pending' group by 1$q$),
('hr-requests', $q$select case when due_at < now() then 'late' else 'open' end, count(*) from public.hr_requests where resolved_at is null and status in ('open', 'in_progress') group by 1$q$),
('requisitions', $q$select status::text, count(*) from public.requisitions where status not in ('filled', 'cancelled') group by 1$q$),
('candidates', $q$select c.stage::text, count(*) from public.candidates c where c.stage not in ('joined', 'rejected', 'withdrawn') and c.requisition_id in (select id from public.requisitions where status in ('approved', 'open', 'on_hold')) group by 1$q$),
('interviews', $q$select case when i.meeting_id is null then 'to_book' else 'booked' end, count(*) from public.interviews i left join public.meetings m on m.id = i.meeting_id where i.cancelled_at is null and (m.id is null or (m.status <> 'cancelled' and m.ends_at > now() and m.starts_at < now() + interval '6 days')) group by 1$q$),
('people-setup', $q$select k, n from (select 'not_signed_in' k, count(*) n from public.people where first_sign_in_at is null and employment_status <> 'exited' and joined_on <= (now() at time zone 'Asia/Kolkata')::date
   union all select 'no_department', count(*) from public.people where department_id is null and role in ('employee', 'team_lead') and employment_status <> 'exited') x where n > 0$q$),
-- The figures (P5 L3, 20261228030000).
('my-blocked', $q$select null, count(*) from public.tasks where assignee_id = me and status = 'blocked'$q$),
('scope-open', $q$select null, count(*) from public.tasks where status = any ('{draft,assigned,acknowledged,in_progress,blocked,submitted,under_review,changes_requested}') and (public.my_role() in ('founder', 'business_head') or department_id in (select d.id from public.departments d join public.business_units u on u.id = d.unit_id where case public.my_role() when 'team_lead' then d.lead_person_id = me when 'digital_marketing_head' then u.code = 'agency' else u.code in ('agency', 'studio', 'ai_studio', 'tech') end) or me in (assignee_id, reviewer_id, assigned_by))$q$),
('scope-overdue', $q$select null, count(*) from public.tasks where now() > due_at and status = any ('{draft,assigned,acknowledged,in_progress,blocked,submitted,under_review,changes_requested}') and (public.my_role() in ('founder', 'business_head') or department_id in (select d.id from public.departments d join public.business_units u on u.id = d.unit_id where case public.my_role() when 'team_lead' then d.lead_person_id = me when 'digital_marketing_head' then u.code = 'agency' else u.code in ('agency', 'studio', 'ai_studio', 'tech') end) or me in (assignee_id, reviewer_id, assigned_by))$q$),
('scope-blocked', $q$select null, count(*) from public.tasks where status = 'blocked' and (public.my_role() in ('founder', 'business_head') or department_id in (select d.id from public.departments d join public.business_units u on u.id = d.unit_id where case public.my_role() when 'team_lead' then d.lead_person_id = me when 'digital_marketing_head' then u.code = 'agency' else u.code in ('agency', 'studio', 'ai_studio', 'tech') end) or me in (assignee_id, reviewer_id, assigned_by))$q$),
('scope-brands', $q$select null, count(*) from public.brands where status = any ('{onboarding,active,paused,notice}')$q$),
('scope-alerts', $q$select severity::text, count(*) from public.alerts where resolved_at is null and state not in ('resolved', 'auto_resolved') group by 1$q$),
('decisions-open', $q$select case when required_by >= (now() at time zone 'Asia/Kolkata')::date then 'open' else 'late' end, count(*) from public.decisions where status = 'open' group by 1$q$),
('brands-active', $q$select null, count(*) from public.brands where kind = 'client' and status in ('active', 'notice')$q$),
('spend-today', $q$select case when a.connection_status <> 'connected' then 'not_connected' when a.last_synced_at < now() - interval '3 hours' or i.s is null then 'not_read' else 'read' end, count(*)
   from public.ad_accounts a left join lateral (select max(spend_today) s from public.ad_spend_intraday where ad_account_id = a.id and (captured_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date) i on true where a.archived_at is null group by 1$q$),
('unit-people', $q$select coalesce((select u.code from public.departments d join public.business_units u on u.id = d.unit_id where d.id = p.department_id and u.code not in ('management', 'shared')), 'other'), count(*) from public.people p where employment_status <> 'exited' group by 1$q$),
('people-mapped', $q$select case when id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$' then 'mapped' else 'not_mapped' end, count(*) from public.people where employment_status <> 'exited' group by 1$q$);
grant select on checks to authenticated;
select is((select string_agg(t.tile, ' ' order by t.tile) from private.home_tiles() t left join checks c on c.tile = t.tile where c.tile is null),
  'appraisals approvals my-review reports-due', 'every tile has an independent count here but these four, which are checked on their own below (my-review in 06_home_blocks)');

-- What the page gets for a tile, as "key=n key=n", or "=n" for a tile without keys.
create function pg_temp.shown(p uuid, t text) returns text language sql as $$
  select pg_temp.val(p, format($q$with s as (select public.home_section(array[%1$L]) -> 'tiles' -> %1$L as v)
    select case when v -> 'keys' = '{}' then '=' || (v ->> 'n') else (select string_agg(k.key || '=' || (k.value ->> 'n'), ' ' order by k.key collate "C") from jsonb_each(v -> 'keys') k) end from s$q$, t)) $$;
create function pg_temp.counted(p uuid, q text) returns text language sql as $$
  select pg_temp.val(p, format($q$select coalesce(string_agg(x.k || '=' || x.n, ' ' order by x.k collate "C") filter (where x.k is not null), '=' || coalesce(sum(x.n), 0)) from (%s) x(k, n)$q$,
    regexp_replace(q, '\mme\M', quote_literal(p) || '::uuid', 'g'))) $$;
create temp table got on commit drop as
  select c.tile, u.who, u.n, pg_temp.shown(u.id, c.tile) as shown, pg_temp.counted(u.id, c.q) as counted
  from checks c join private.home_tiles() t on t.tile = c.tile join users u on u.role = any (t.roles);
select is((select string_agg(format('%s for %s: %s, not %s', tile, who, shown, counted), '; ' order by tile, n) from got where shown is distinct from counted), null,
  'every tile, for every role that has it, equals the independent count asked as that person');
select cmp_ok((select count(*)::int from got), '>', 200, 'a tile and role at a time: more than 200 comparisons');
select is((select string_agg(tile, ' ' order by tile) from (select tile from got group by tile having bool_and(shown = '=0')) x
   -- On a Sunday nothing is due later this week, on a holiday nobody owes an update.
   where not (tile = 'my-due-week' and extract(isodow from pg_temp.d(0)) = 7)
     and not (tile = 'board' and exists (select 1 from public.holidays where day = pg_temp.d(0)))), null,
  'the fixtures give every tile something to count for at least one role');

-- =====================================================================================================
-- 2. The list behind a number
-- =====================================================================================================
create temp table lists (tile text, who text, key text, n int, total int, listed int, unnamed int, twice int) on commit drop;
grant all on lists to authenticated;
do $$
declare
  r record;
  answer jsonb;
begin
  for r in select t.tile, u.who, u.id from private.home_tiles() t join pg_temp.users u on u.role = any (t.roles) loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    answer := public.home_section(array[r.tile]) -> 'tiles' -> r.tile;
    insert into pg_temp.lists
    select r.tile, r.who, k.key, (k.v ->> 'n')::int, max((p.page ->> 'total')::int), count(x)::int,
           (count(x) filter (where nullif(x ->> 'label', '') is null))::int, (count(x) - count(distinct (x ->> 'id', x ->> 'key', x ->> 'at')) filter (where x is not null))::int
    from (select null as key, answer as v union all select e.key, e.value from jsonb_each(answer -> 'keys') e) k
    cross join lateral (select public.home_records(r.tile, k.key, g * 10, 10) as page from generate_series(0, greatest((k.v ->> 'n')::int - 1, 0) / 10) g) p
    left join lateral jsonb_array_elements(p.page -> 'rows') x on true
    where answer is not null group by 1, 2, 3, 4;
    reset role;
  end loop;
end $$;
select is((select string_agg(format('%s %s for %s: %s, list %s of %s', tile, key, who, n, listed, total), '; ') from lists where n is distinct from total or n is distinct from listed), null,
  'the list behind every number, and behind every key of it, holds exactly as many records, page by page');
select is((select string_agg(distinct tile, ' ') from lists where twice > 0), null, 'no record comes twice under the same key and day');
select is((select string_agg(distinct tile || ' ' || who, ', ') from lists where unnamed > 0), null, 'every record in a list has a name for whoever sees the list');
select is(pg_temp.val(pg_temp.u('founder'), $$ select public.home_records('unit-alerts', 'agency') ->> 'total' $$),
  pg_temp.val(pg_temp.u('founder'), $$ select count(*) from public.alerts a join public.departments d on d.id = a.department_id join public.business_units u on u.id = d.unit_id where u.code = 'agency' and a.state in ('open', 'acknowledged', 'snoozed') $$),
  'the first part of a key opens every severity of the unit');
select is(pg_temp.val(pg_temp.u('emp'), $$ select (r -> 'rows' -> 0) - 'at' - 'id' from (select public.home_records('my-alerts', 'critical') r) x $$)::jsonb,
  '{"type": "alert", "key": "critical", "who": null, "path": "/tasks/KG-4101?tab=remarks", "label": "Home alert 1", "amount": null, "missing": false}'::jsonb,
  'a row says what it is, where it opens and which key it is under');
select is(pg_temp.val(pg_temp.u('dmh'), $$ select string_agg(x ->> 'label', ', ' order by o) from jsonb_array_elements(public.home_records('my-overdue') -> 'rows') with ordinality y(x, o) $$),
  pg_temp.val(pg_temp.u('dmh'), $$ select string_agg(key || ' · ' || title, ', ' order by due_at) from public.tasks where assignee_id = public.current_person_id() and due_at < now() and status not in ('approved', 'closed', 'cancelled') $$),
  'what waits longest comes first');
select is(pg_temp.val(pg_temp.u('bh'), $$ select string_agg((x ->> 'at')::timestamptz::text, ',' order by o) = string_agg((x ->> 'at')::timestamptz::text, ',' order by (x ->> 'at')::timestamptz desc) from jsonb_array_elements(public.home_records('changes', null, 0, 50) -> 'rows') with ordinality y(x, o) $$),
  'true', 'the list of changes starts with the newest');
select is((select string_agg(pg_temp.val(pg_temp.u(v.who), format('select string_agg(x ->> ''amount'', '','' order by o) = string_agg(x ->> ''amount'', '','' order by (x ->> ''amount'')::bigint desc nulls last) from jsonb_array_elements(public.home_records(%L, null, 0, 50) -> ''rows'') with ordinality y(x, o)', v.tile)), ' ')
           from (values ('tl', 'capacity'), ('dmh', 'ad-spend')) v(who, tile)), 'true true', 'who is furthest over their capacity, and the account furthest over its cap, come first');
insert into public.sows (id, brand_id, opportunity_id, version, status) values (pg_temp.x(236), null, pg_temp.x(402), 1, 'draft');
select is(pg_temp.val(pg_temp.u('am'), $$ select string_agg(distinct coalesce(x ->> 'path', 'no link'), ' ' order by coalesce(x ->> 'path', 'no link')) from jsonb_array_elements(public.home_records('sows-unsigned', 'draft') -> 'rows') x $$), '/sales/OPP-4102 no link',
  'a SOW opens its deal; one without a deal has no page that shows it, so no link');
select is(pg_temp.val(pg_temp.u('bh'), $$ select jsonb_array_length(public.home_records('unit-overdue', null, 0, 100000) -> 'rows') <= 50 and jsonb_array_length(public.home_records('unit-overdue', null, -5, 0) -> 'rows') = 1 $$), 'true',
  'a page holds 1 to 50 records, whatever is asked');

-- =====================================================================================================
-- 3. Who has which tile
-- =====================================================================================================
create function pg_temp.has(t text) returns text language sql as $$
  select string_agg(case when pg_temp.val(u.id, format('select public.home_section(array[%1$L]) -> ''tiles'' ? %1$L', t)) = 'true' then u.who end, ' ' order by u.n) from pg_temp.users u $$;
select is((select string_agg(x.tile, ' ' order by x.tile) from (select t.tile, pg_temp.has(t.tile) as who,
     (select string_agg(u.who, ' ' order by u.n) from users u where u.role = any (t.roles)) as wanted from private.home_tiles() t where t.later is null) x where x.who is distinct from x.wanted), null,
  'the section answers a tile to exactly the roles home_tiles names');
select is((select string_agg(format('%s for %s', t.tile, u.who), ', ') from private.home_tiles() t join users u on not u.role = any (t.roles)
           where pg_temp.val(u.id, format('select public.home_records(%L)', t.tile)) is not null
              or pg_temp.val(u.id, format('select (public.home_section(array[%1$L], %1$L) - ''units'' - ''departments'')::text', t.tile)) <> '{"rows": [], "tiles": {}}'), null,
  'nobody else gets a number, a 0, a row or a list of it');
-- docs/04 §2 and §3, written out: money, people, hiring and settings are pinned by hand.
select is((select string_agg(x.tile || ':' || pg_temp.has(x.tile), ' | ' order by x.tile)
           from unnest('{unit-pipeline,unit-revenue,pipeline,renewals,sows-unsigned,invoices-to-send,invoices-unpaid,payments-month,proposals-waiting,follow-ups,leads-unrouted}'::text[]) x(tile)),
  'follow-ups:exec ops | invoices-to-send:hos am fin | invoices-unpaid:fin | leads-unrouted:hos ops | payments-month:fin | pipeline:hos | proposals-waiting:hos exec am | renewals:hos am | sows-unsigned:hos am | unit-pipeline:founder bh | unit-revenue:founder bh',
  'sales and money: only for the roles of docs/04 §2 and §3');
select is((select string_agg(x.tile || ':' || pg_temp.has(x.tile), ' | ' order by x.tile)
           from unnest('{leave-waiting,hr-requests,people-changes,joiners,joiner-items,requisitions,candidates,interviews,people-setup,capacity,ad-spend}'::text[]) x(tile)),
  'ad-spend:dmh | candidates:talent | capacity:tl | hr-requests:hr | interviews:talent | joiner-items:hr | joiners:hr | leave-waiting:hr | people-changes:hr | people-setup:admin | requisitions:talent',
  'people, hiring and settings: only for the roles of docs/04 §2 and §3');
select is(pg_temp.val(pg_temp.x(3), $$ select (public.home_section('{my-open,my-alerts}') ->> 'tiles') || coalesce(public.home_records('my-open')::text, ' none') $$), '{} none', 'someone who is not signed in to the panel gets nothing');
select is((select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p where p.proname ~ '^(home_|brands_delivery)' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute')) and p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)), null,
  'anon and the service role run none of these functions');
select is((select string_agg(p.proname, ' ' order by p.proname) from pg_proc p where p.proname ~ '^(home_|brands_delivery)' and p.prosecdef and p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)), 'home_blockers home_brand_services home_brand_units home_brands home_deliverables home_department_alerts home_fees_on home_open_alerts home_people_mapped home_record_card home_task_reviews home_top_alerts home_top_fees home_waiting',
  'only these helpers run with the owner''s rights; every count is the caller''s own reading (RLS)');
select is(pg_temp.values_of($$ select md5(coalesce(string_agg(x::text, ',' order by x), '')) from private.home_brands() x $$), pg_temp.values_of($$ select md5(coalesce(string_agg(id::text, ',' order by id), '')) from public.brands $$),
  'home_brands is exactly the brands each of the 14 roles can read');
select is(pg_temp.values_of($$ select md5(coalesce(string_agg(x.id::text, ',' order by x.id), '')) from private.home_blockers() x $$), pg_temp.values_of($$ select md5(coalesce(string_agg(id::text, ',' order by id), '')) from public.blockers where status = 'open' $$),
  'home_blockers is exactly the open blockers each of the 14 roles can read');
select is(pg_temp.values_of($$ select count(*) from public.alerts a where a.id in (select private.home_department_alerts()) $$),
  pg_temp.values_of($$ select count(*) from public.alerts a where public.my_role() in ('digital_marketing_head', 'operations_head') and a.state in ('open', 'acknowledged', 'snoozed') and a.department_id in (select private.reach_work_departments()) $$),
  'home_department_alerts leaves out no open alert that the two heads can read in their departments');
select is(pg_temp.values_of($$ select count(*) from private.home_department_alerts() where public.my_role() not in ('digital_marketing_head', 'operations_head') $$), btrim(repeat('0 ', 14)), 'and names none to anybody else');
select is(pg_temp.values_of($$ select count(*) from private.home_top_alerts() $$) || ' | ' || pg_temp.values_of($$ select count(*) from private.home_top_fees() $$),
  (select n || ' ' || n || repeat(' 0', 12) from (select count(*)::text as n from public.alerts where state in ('open', 'acknowledged', 'snoozed')) x) || ' | 17 17' || repeat(' 0', 12),
  'every open alert, and the fees, only for the Founder and the Business Head');
select is(pg_temp.values_of($$ select count(*) from private.home_brand_units() b where not public.can_see_brand(b.brand_id) $$), btrim(repeat('0 ', 14)), 'the units of a brand are told only to those who can open the brand');
select is(pg_temp.val(pg_temp.u('emp'), format($$ select coalesce(label, 'nothing') from private.home_record_card('contract', %L) $$, pg_temp.x(211))), 'nothing', 'a record''s name is told only to those who can open it');

-- =====================================================================================================
-- 4. Money and what is missing
-- =====================================================================================================
create function pg_temp.sum_of(p text, t text, k text) returns text language sql as $$
  select pg_temp.val(pg_temp.u(p), format($q$select concat_ws(' ', x ->> 'n', coalesce(x ->> 'amount', '-'), x ->> 'missing') from (select public.home_section(array[%1$L]) -> 'tiles' -> %1$L -> 'keys' -> %2$L as x) y$q$, t, k)) $$;
select is(concat_ws(' | ', pg_temp.sum_of('founder', 'unit-revenue', 'agency'), pg_temp.sum_of('bh', 'unit-revenue', 'studio'), pg_temp.sum_of('bh', 'unit-revenue', 'ai_studio'),
                    pg_temp.sum_of('bh', 'unit-revenue', 'tech'), pg_temp.sum_of('bh', 'unit-revenue', 'other')),
  '6 41000001 0 | 4 26000000 1 | 2 1000000 0 | 1 - 0 | 4 76000000 0',
  'monthly fees of a unit, in paise: the lines that run today, and the rest of a contract''s fee when all its lines are of the unit; else that rest is outside the units. Missing only where neither the contract nor the line has a fee');
select is(pg_temp.val(pg_temp.u('founder'), $$ select public.home_section('{unit-revenue}') -> 'tiles' -> 'unit-revenue' ->> 'amount' $$),
  (select sum(greatest(c.monthly_fee, (select sum(l.monthly_fee) from public.contract_services l where l.contract_id = c.id and coalesce(l.start_on <= pg_temp.d(0), true) and coalesce(l.end_on >= pg_temp.d(0), true))))::text
   from public.contracts c join public.brands b on b.id = c.brand_id and b.kind = 'client' where c.status = 'active'),
  'added up, every contract counts once: the higher of its own fee and its running lines');
select is(pg_temp.val(pg_temp.u('bh'), $$ select string_agg((x ->> 'label') || '=' || coalesce(x ->> 'amount', '-'), ' | ' order by (x ->> 'amount')::bigint desc) from jsonb_array_elements(public.home_records('unit-revenue', 'other') -> 'rows') x $$),
  (select string_agg(b.name || ' · contract ' || v.c || ', not split by service=' || v.a, ' | ' order by v.a desc)
   from (values (2, 'H-9', 40000000), (4, 'H-8', 30000000), (4, 'H-4', 5000000), (1, 'H-11', 1000000)) v(brand, c, a) join public.brands b on b.id = pg_temp.b(v.brand)),
  'the part of a fee that no line has is a row of its own that says so: Rs 4,00,000 of 5, all of 3, a contract without lines, and Rs 10,000 beside a line that starts and one that ends today');
select is(pg_temp.sum_of('founder', 'unit-pipeline', 'tech') || ' | ' || pg_temp.sum_of('founder', 'unit-pipeline', 'ai_studio') || ' | ' || pg_temp.sum_of('founder', 'unit-pipeline', 'other'), '1 1100001 0 | 1 1100001 0 | 1 - 1',
  'a deal for two units is in both with its whole value; one without a value says so; a won deal and a duplicate are not in the pipeline');
select is(pg_temp.sum_of('hos', 'pipeline', 'c1'),
  (select concat_ws(' ', count(*), sum(expected_monthly_value), count(*) filter (where expected_monthly_value is null)) from public.opportunities where stage = 'c1'), 'the pipeline adds what is known and counts what has no value');
select is(pg_temp.sum_of('fin', 'invoices-unpaid', 'overdue') || ' | ' || pg_temp.sum_of('fin', 'invoices-unpaid', 'not_due'), '1 1030000 0 | 1 - 1',
  'still to be paid: the total less payments and TDS, a cancelled payment not; an invoice without a total is missing, not 0');
select is(pg_temp.val(pg_temp.u('fin'), $$ select public.home_section('{payments-month}') -> 'tiles' -> 'payments-month' ->> 'amount' $$), '100000', 'payments received this month, without the cancelled one');
select is(pg_temp.sum_of('dmh', 'ad-spend', 'not_read') || ' | ' || pg_temp.sum_of('dmh', 'ad-spend', 'over') || ' | ' || pg_temp.sum_of('dmh', 'ad-spend', 'near'), '1 999 1 | 1 100 0 | 1 99 0',
  'an account not read for 3 hours is missing, whatever its last number was; near the cap is not over it');
select is((select string_agg(distinct t.tile, ' ' order by t.tile) from private.home_tiles() t join users u on u.role = any (t.roles)
           where pg_temp.val(u.id, format('select public.home_section(array[%1$L]) -> ''tiles'' -> %1$L ->> ''amount''', t.tile)) is not null),
  'ad-spend capacity changes invoices-unpaid payments-month pipeline spend-today unit-pipeline unit-revenue', 'no other tile carries an amount');

-- =====================================================================================================
-- 5. Modules without data yet
-- =====================================================================================================
select is(coalesce(pg_temp.has('reports-due'), '-') || ' | ' || coalesce(pg_temp.has('appraisals'), '-'), '- | -', 'client reports and performance reviews are left out while there are none');
insert into public.client_reports (id, brand_id, kind, period_start, period_end, due_at, sent_at)
values (pg_temp.x(701), pg_temp.b(1), 'monthly', pg_temp.d(-40), pg_temp.d(-10), now() - interval '1 day', null), (pg_temp.x(702), pg_temp.b(2), 'monthly', pg_temp.d(-40), pg_temp.d(-10), now() + interval '1 day', null),
       (pg_temp.x(703), pg_temp.b(2), 'daily', pg_temp.d(-2), pg_temp.d(-2), now() - interval '1 day', now());
insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on, status)
values (pg_temp.x(711), pg_temp.u('emp'), '2026 H2', pg_temp.u('tl'), pg_temp.d(-1), 'draft'), (pg_temp.x(712), pg_temp.u('tl'), '2026 H2', pg_temp.u('dmh'), pg_temp.d(5), 'submitted'), (pg_temp.x(713), pg_temp.u('exec'), '2026 H1', pg_temp.u('hos'), pg_temp.d(-150), 'draft');
select is(pg_temp.shown(pg_temp.u('am'), 'reports-due') || ' | ' || pg_temp.shown(pg_temp.u('hr'), 'appraisals') || ' | ' || pg_temp.has('reports-due'), 'late=1 soon=1 | late=1 submitted=1 | dmh am',
  'they come with the first row: reports not sent, and the reviews of the last cycle');

-- =====================================================================================================
-- 6. Side by side, KPIs and /brands
-- =====================================================================================================
select is(pg_temp.val(pg_temp.u('dmh'), $$ select string_agg(d ->> 'code', ' ' order by d ->> 'code') from jsonb_array_elements(public.home_section('{dept-overdue}') -> 'departments') d $$), 'influencer performance_ads seo social_media',
  'the Digital Marketing Head has the Agency departments side by side, also those without work');
select is(pg_temp.val(pg_temp.u('oh'), $$ select string_agg(d ->> 'code', ' ' order by d ->> 'code') from jsonb_array_elements(public.home_section('{dept-overdue}') -> 'departments') d $$), 'ai influencer performance_ads seo social_media studio tech', 'the Operations Head has the departments of all four units');
select is(pg_temp.values_of($$ select jsonb_array_length(nullif(public.home_section('{unit-overdue}') -> 'units', 'null')) $$), '4 4 - - - - - - - - - - - -', 'the four units are for the Founder and the Business Head');
insert into public.kpi_measurements (kpi_code, subject_type, subject_id, period_start, period_end, numerator, denominator, actual_value, data_complete)
select 'BH-01', 'unit', pg_temp.unit('studio'), p.period_start, p.period_end, 3, 4, 75, true from kpi.period_of('week', pg_temp.d(0)) p;
select is(pg_temp.values_of($$ select string_agg(scope_code || ':' || code || '=' || coalesce(kpi ->> 'actual', 'none'), ',') from public.home_kpis('[{"scope": "unit", "of": "studio", "code": "BH-01"}, {"scope": "unit", "of": "tech", "code": "BH-01"}, {"scope": "unit", "of": "studio", "code": "no such"}]') $$),
  'studio:BH-01=75,tech:BH-01=none studio:BH-01=75,tech:BH-01=none - studio:BH-01=75,tech:BH-01=none - - - - - - studio:BH-01=75,tech:BH-01=none - - -',
  'home_kpis gives a unit''s KPI to whoever may open the unit''s scorecard, and says when nothing was measured');
select is(pg_temp.values_of($$ select string_agg(b.slug || ':' || concat_ws('/', d.behind, d.open, d.done, d.not_counted), ',' order by b.slug) from public.brands_delivery() d join public.brands b on b.id = d.brand_id $$),
  pg_temp.values_of($$ select string_agg(x.slug || ':' || concat_ws('/', x.b, x.o, x.d, x.nc), ',' order by x.slug) from (
      select b.slug, count(*) filter (where l.behind) as b, count(*) filter (where not l.behind and l.delivered_qty < l.planned_qty) as o,
             count(*) filter (where l.delivered_qty >= l.planned_qty) as d, count(*) filter (where not l.behind and l.delivered_qty is null) as nc
      from public.brands b cross join lateral public.brand_deliverables(b.id, 1) l where public.my_role() <> 'sales_ops' group by b.slug) x $$),
  'the delivery column of /brands is what the brand page counts, for everyone who can open the brand, and nothing for Sales Ops');
select isnt(pg_temp.val(pg_temp.u('am'), $$ select done from public.brands_delivery() $$), null, 'the Account Manager has a brand with lines this month');

-- =====================================================================================================
-- 7. What waits for my decision: everything the database lets me decide, tried out, for every role and kind
-- =====================================================================================================
do $$
declare
  t text;
begin
  foreach t in array '{tasks,sows,projects,milestones,handoffs,decisions,budget_plans,leave_requests,joiner_setups,setup_requests,access_requests,requisitions,hr_requests}'::text[] loop
    execute format('alter table public.%I enable trigger user', t);
  end loop;
end $$;
-- Covering somebody: the Operations Head for the Business Head, the Digital Marketing Head for the Account Manager, an
-- employee for the Team Lead; and one that is over.
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
values (pg_temp.u('bh'), pg_temp.u('oh'), pg_temp.d(-1), pg_temp.d(3), '{approvals}'), (pg_temp.u('am'), pg_temp.u('dmh'), pg_temp.d(-1), pg_temp.d(3), '{approvals}'),
       (pg_temp.u('tl'), pg_temp.u('emp'), pg_temp.d(-1), pg_temp.d(3), '{approvals}'), (pg_temp.u('bh'), pg_temp.u('talent'), pg_temp.d(-9), pg_temp.d(-1), '{approvals}');
-- Two that are the Founder's alone, whoever covers (P2-T11, 2026-12-27): a request about the Business Head, and somebody
-- who is to become HR. The ordinary HR request beside it is on HR's own section, not here.
insert into public.hr_requests (id, person_id, summary, founder_only) values (pg_temp.x(591), pg_temp.u('emp'), 'Home', true), (pg_temp.x(592), pg_temp.u('emp'), 'Home', false);
insert into public.setup_requests (id, person_id, kind, scope_id, approver_id, created_by) values (pg_temp.x(593), pg_temp.u('emp'), 'hr_role', pg_temp.u('emp'), pg_temp.u('founder'), pg_temp.u('bh'));
-- Each kind: what waits, and the decision itself. sure: only a decision that goes through counts. The others are functions
-- that first ask who is calling and then refuse what the caller has not seen; past the first question the caller may decide.
create temp table kinds (kind text, waits text, decide text, sure boolean) on commit drop;
insert into kinds values
  ('decision', 'select id from public.decisions where status = ''open''', 'update public.decisions set status = ''decided'', decision = ''Yes'' where id = %L', true),
  ('sow', 'select id from public.sows where status = ''in_review''', 'select public.approve_sow(%L, null)', false),
  ('requisition', 'select id from public.requisitions where status = ''draft''', 'select public.decide_requisition(%L, null, true)', false),
  ('project', 'select id from public.projects where status = ''awaiting_approval''', 'select public.decide_project_proposal(%L, true)', false),
  ('budget_plan', 'select id from public.budget_plans where status = ''draft''', 'select public.approve_budget_plan(%L, null)', false),
  ('joiner_setup', 'select id from public.joiner_setups where status = ''submitted''', 'select public.decide_joiner_setup(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, false, ''Home'')', true),
  ('setup_request', 'select id from public.setup_requests where status = ''pending''', 'select public.decide_setup_request(%L, false, ''Home'')', true),
  ('access_request', 'select id from public.access_requests where status = ''pending''', 'select public.decide_access_request(%L, false, ''Home'')', true),
  ('hr_request', 'select id from public.hr_requests where founder_only and status in (''open'', ''in_progress'')', 'update public.hr_requests set status = ''resolved'' where id = %L', true),
  ('leave_request', 'select id from public.leave_requests where status = ''pending''', 'update public.leave_requests set status = ''declined'' where id = %L', true),
  ('milestone', 'select id from public.milestones where status = ''submitted''', 'update public.milestones set status = ''changes_requested'' where id = %L', true),
  -- Of tasks only those that name me, someone I cover for, or nobody: see private.home_waiting.
  ('task_review', 'select id from public.tasks where status in (''submitted'', ''under_review'')', 'update public.tasks set status = ''approved'' where id = %L', true),
  ('handoff', 'select id from public.handoffs where status = ''requested''', 'update public.handoffs set status = ''accepted'' where id = %L', true);
create function pg_temp.may(p uuid, q text, p_sure boolean) returns boolean language plpgsql as $$
declare
  n bigint;
  res boolean;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    raise exception using errcode = 'XT003', message = n::text;
  exception
    when sqlstate 'XT003' then res := sqlerrm <> '0';
    when insufficient_privilege then res := false;
    when others then res := not p_sure;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create temp table truth (who text, kind text, id uuid, may boolean, named uuid) on commit drop;
do $$
declare
  k record;
  r uuid;
begin
  for k in select * from kinds loop
    for r in execute k.waits loop
      insert into truth select u.who, k.kind, r, pg_temp.may(u.id, format(k.decide, r), k.sure),
                               case when k.kind = 'task_review' then (select t.reviewer_id from public.tasks t where t.id = r and private.checker_decides(t.reviewer_id, t.id)) end from users u;   -- one who may not decide is none
    end loop;
  end loop;
end $$;
create temp table listed (who text, kind text, id uuid, label text) on commit drop;
grant all on listed to authenticated;
do $$
declare
  u record;
begin
  for u in select * from pg_temp.users loop
    perform set_config('request.jwt.claims', json_build_object('sub', u.id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into pg_temp.listed
    select u.who, replace(x ->> 'key', '_other', ''), (x ->> 'id')::uuid, x ->> 'label'
    from generate_series(0, 5) p cross join lateral jsonb_array_elements(public.home_records('approvals', null, p * 50, 50) -> 'rows') x;
    reset role;
  end loop;
end $$;
select is((select string_agg(format('%s %s %s: home %s, database %s', coalesce(t.who, l.who), coalesce(t.kind, l.kind), right(coalesce(t.id, l.id)::text, 3), l.id is not null, coalesce(t.may, false)), '; ' order by t.kind, t.who)
           from (select * from truth t where t.may and (t.named is null or t.named = pg_temp.u(t.who)
                   or exists (select 1 from public.delegations d where d.from_person_id = t.named and d.to_person_id = pg_temp.u(t.who) and pg_temp.d(0) between d.starts_on and d.ends_on))) t
           full join listed l on (l.who, l.kind, l.id) = (t.who, t.kind, t.id) where t.id is null or l.id is null), null,
  'for every role and every kind, the home lists exactly what the database lets that person decide, for themselves and for those they cover for');
select is((select string_agg(distinct kind, ' ' order by kind) from truth t where t.may and not exists (select 1 from listed l where (l.who, l.kind, l.id) = (t.who, t.kind, t.id))), 'task_review',
  'what somebody could decide and the home does not list is only the review of a task that names another reviewer');
select is((select string_agg(x, ' ' order by x) from (select distinct kind as x from kinds except select kind from listed) y), null, 'every kind is somebody''s to decide here');
select is((select string_agg(who || ' ' || kind, ', ') from listed where nullif(label, '') is null), null, 'every one has a name, also for someone who covers for the approver');
select is((select string_agg(who || ' ' || kind, ', ' order by kind) from listed where id in (pg_temp.x(591), pg_temp.x(593))), 'founder hr_request, founder setup_request', 'a request about the Business Head and somebody who is to become HR wait for the Founder in person');
select is((select string_agg(distinct kind, ' ' order by kind) from listed where who = 'oh' and kind in ('joiner_setup', 'milestone', 'project')), 'joiner_setup milestone project',
  'covering for the Business Head: the Operations Head has the joiner that waits for them');
select is((select string_agg(who, ' ' order by who) from listed where id = pg_temp.x(314)), 'bh dmh founder oh', 'the milestone of a project the Team Lead owns waits for the head of the unit, the Operations Head, the Business Head and the Founder');
select is((select string_agg(who, ' ' order by who) from listed where id = pg_temp.x(135)), 'bh dmh founder oh', 'a handoff the Team Lead asked for themselves is not theirs to accept, nor for whoever covers for them');
select is(pg_temp.val(pg_temp.u('founder'), $$ select string_agg(k.key, ' ' order by k.key) from jsonb_each(public.home_section('{approvals}') -> 'tiles' -> 'approvals' -> 'keys') k where k.key like 'decision%' $$), 'decision decision_other',
  'decisions asked of the other of the two are named as such');

-- =====================================================================================================
-- P5 loose ends A: contracts loaded from a file, planned to end, and ended today (20261226237000, 20261226236000)
-- =====================================================================================================
create function pg_temp.fees() returns text language plpgsql as $$
declare
  r text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('founder'), 'role', 'authenticated')::text, true);
  select count(*) || ' ' || coalesce(sum(monthly_fee), 0) into r from private.home_top_fees();
  perform set_config('request.jwt.claims', '', true);
  return r;
end $$;
create temp table was on commit drop as select pg_temp.shown(pg_temp.u('hos'), 'invoices-to-send') as invoices, pg_temp.shown(pg_temp.u('hos'), 'renewals') as renewals, pg_temp.fees() as fees;
insert into public.brands (id, slug, name, kind, status, account_manager_id) values (pg_temp.x(890), 'home-p5', 'Home P5', 'client', 'active', pg_temp.u('am'));
insert into public.contracts (id, brand_id, number, pricing_model, status, start_on, imported_on, monthly_fee) values (pg_temp.x(891), pg_temp.x(890), 'H-P5-1', 'retainer', 'active', pg_temp.d(-400), pg_temp.d(0), 700);
select is(pg_temp.shown(pg_temp.u('hos'), 'invoices-to-send'), (select invoices from was), 'invoices to send: not a contract that was loaded this month');
update public.contracts set imported_on = pg_temp.d(-40) where id = pg_temp.x(891);
select isnt(pg_temp.shown(pg_temp.u('hos'), 'invoices-to-send'), (select invoices from was), 'control: loaded earlier it is one more');
update public.contracts set end_on = pg_temp.d(10), renewal_on = pg_temp.d(10), end_decided_at = now() where id = pg_temp.x(891);
select is(pg_temp.shown(pg_temp.u('hos'), 'renewals'), (select renewals from was), 'renewals: not a contract whose end is planned');
update public.contracts set end_decided_at = null where id = pg_temp.x(891);
select isnt(pg_temp.shown(pg_temp.u('hos'), 'renewals'), (select renewals from was), 'control: a term that runs out is one more');
create temp table running on commit drop as select pg_temp.fees() as fees;
update public.contracts set status = 'ended', end_on = pg_temp.d(0), ended_at = now() where id = pg_temp.x(891);
select is(pg_temp.fees(), (select fees from running), 'monthly fees: a contract that ended today still counts today');
update public.contracts set end_on = pg_temp.d(-1) where id = pg_temp.x(891);
select is(pg_temp.fees(), (select fees from was), 'and tomorrow it no longer does');
update public.contracts set end_on = pg_temp.d(0), paused_on = pg_temp.d(0) where id = pg_temp.x(891);
select is(pg_temp.fees(), (select fees from was), 'nor one that ended during a pause');

select * from finish();
rollback;

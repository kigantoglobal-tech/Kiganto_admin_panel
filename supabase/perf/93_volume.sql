-- P5 speed: the volume of the final review (orchestration/reports/P5-T01-security-web.md, Speed), as it will be after
-- some months of use. Fictional data only. Unlike the other files here it KEEPS what it writes, so it runs only on a
-- database that is thrown away afterwards, and only when that is said:
--
--   (echo '\set throwaway yes'; cat supabase/perf/93_volume.sql) | docker exec -i <container> psql -U postgres -d postgres
--   then 94_page_statements.sql measures the statements of the pages on it.
--
-- 60 people, 46 brands, 30,000 tasks, 14,000 daily updates, 7,000 remarks with 28,000 messages, 96,000 notifications,
-- 12,000 alerts (600 open), 21,200 posts, 3,800 studio items, 1,800 handoffs, 1,500 blockers, 3,000 access requests (2,000 waiting), and smaller numbers of
-- what those pages read beside them. Ids are made from names, so two loads give the same rows. Triggers are off while it
-- loads. scripts/perf.sh skips it without the switch: it stops here with a notice and no error.
\set ON_ERROR_STOP 1
\if :{?throwaway}
\else
  \echo '93_volume: skipped (it keeps what it writes; say \\set throwaway yes on a throwaway database)'
  \quit
\endif
begin;
set local statement_timeout = 0;
set local synchronous_commit = off;
set local session_replication_role = replica;

create function pg_temp.vid(p_kind text, n bigint) returns uuid language sql immutable as $$
  select md5('kiganto-volume:' || p_kind || ':' || n)::uuid $$;
-- A number from 0 to m - 1 that looks random and is the same every time.
create function pg_temp.rnd(p_kind text, n bigint, m int) returns int language sql immutable as $$
  select (('x' || substr(md5(p_kind || ':' || n), 1, 7))::bit(28)::int % m) $$;

-- ---- people: the 14 seeded ones can sign in; 46 more --------------------------------------------------------------
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$' and auth_user_id is null;
create temp table v_dept as
  select d.id, d.code, d.unit_id, row_number() over (order by d.code) - 1 as n from public.departments d
  where d.code in ('performance_ads', 'seo', 'social_media', 'influencer', 'studio', 'ai', 'tech');
create temp table v_people as
  select i, pg_temp.vid('person', i) as id,
         case when i <= 6 then 'team_lead' when i <= 9 then 'account_manager' when i <= 13 then 'sales_exec' else 'employee' end::public.app_role as role,
         case when i <= 6 then (array['performance_ads', 'seo', 'influencer', 'studio', 'ai', 'tech'])[i]
              when i <= 9 then 'account_management' when i <= 13 then 'sales'
              else (array['performance_ads', 'seo', 'social_media', 'influencer', 'studio', 'ai', 'tech'])[1 + i % 7] end as code
  from generate_series(1, 46) i;
insert into public.people (id, auth_user_id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status, joined_on, created_at)
select v.id, v.id, 'volume' || v.i || '@kigantoglobal.test', 'Volume Person ' || v.i, v.role, d.unit_id, d.id,
       case when v.role = 'employee' then coalesce((select l.id from v_people l where l.role = 'team_lead' and l.code = v.code),
                                                   'a0000000-0000-4000-8000-000000000009')
            when v.role = 'team_lead' and v.i <= 3 then 'a0000000-0000-4000-8000-000000000003'
            when v.role = 'team_lead' then 'a0000000-0000-4000-8000-000000000004'
            else 'a0000000-0000-4000-8000-000000000005' end::uuid,
       'active', current_date - 700, now() - interval '700 days'
from v_people v join public.departments d on d.code = v.code;
update public.people set created_at = now() - interval '700 days' where created_at > now() - interval '700 days';
update public.departments d set lead_person_id = v.id from v_people v where v.role = 'team_lead' and v.code = d.code and d.lead_person_id is null;
update public.business_units set head_person_id = 'a0000000-0000-4000-8000-000000000004'
where code in ('studio', 'ai_studio', 'tech') and head_person_id is null;
create temp table v_worker as
  select p.id, p.department_id, d.code, p.manager_id, row_number() over (partition by p.department_id order by p.id) - 1 as n,
         count(*) over (partition by p.department_id)::int as of
  from public.people p join v_dept d on d.id = p.department_id where p.role in ('team_lead', 'employee');
create temp table v_all as select id, row_number() over (order by id) - 1 as n from public.people;

-- ---- brands, contracts, sites and accounts -------------------------------------------------------------------------
insert into public.brands (id, slug, name, kind, status, account_manager_id, created_at)
select pg_temp.vid('brand', i), 'volume-brand-' || i, 'Volume Brand ' || i, 'client', 'active',
       case when i % 4 = 0 then 'a0000000-0000-4000-8000-000000000008'::uuid else pg_temp.vid('person', 6 + i % 4) end, now() - interval '600 days'
from generate_series(1, 40) i;
create temp table v_brand as select id, row_number() over (order by slug) - 1 as n, account_manager_id from public.brands;
insert into public.contracts (id, brand_id, pricing_model, status, start_on, monthly_fee)
select pg_temp.vid('contract', i), pg_temp.vid('brand', i), 'retainer', 'active', current_date - 400, 10000000 from generate_series(1, 40) i;
create temp table v_service as select id, row_number() over (order by code) - 1 as n, count(*) over () ::int as of from public.services;
insert into public.contract_services (id, contract_id, service_id, monthly_fee, start_on)
select pg_temp.vid('line', i * 10 + k), pg_temp.vid('contract', i), s.id, 3000000, current_date - 400
from generate_series(1, 40) i cross join generate_series(0, 2) k join v_service s on s.n = (i * 5 + k * 7) % s.of;
insert into public.brand_members (id, brand_id, person_id, role_on_brand, from_date)
select pg_temp.vid('member', b.n * 10 + k), b.id, w.id, 'executor', current_date - 300
from v_brand b cross join generate_series(0, 3) k
join (select id, row_number() over (order by id) - 1 as n, count(*) over ()::int as of from v_worker) w on w.n = (b.n * 4 + k) % w.of
on conflict do nothing;
insert into public.social_accounts (id, brand_id, platform, handle, connection_status)
select pg_temp.vid('social', b.n * 2 + k), b.id, (array['instagram', 'facebook'])[1 + k]::public.social_platform, 'volume' || b.n || '_' || k, 'connected'
from v_brand b cross join generate_series(0, 1) k;
insert into public.social_metrics_daily (social_account_id, date, followers, reach)
select a.id, current_date - g, 1000 + g, 50 from public.social_accounts a cross join generate_series(1, 300) g on conflict do nothing;
insert into public.ad_accounts (id, brand_id, platform, external_id, name, connection_status, owner_id)
select pg_temp.vid('ads', b.n), b.id, 'meta', (900000 + b.n)::text, 'Volume ads ' || b.n, 'connected', (select id from v_worker where code = 'performance_ads' and n = b.n % of)
from v_brand b;
insert into public.ad_campaigns (id, ad_account_id, external_id, name, status)
select pg_temp.vid('campaign', b.n * 3 + k), pg_temp.vid('ads', b.n), (800000 + b.n * 3 + k)::text, 'Volume campaign ' || k, 'ACTIVE'
from v_brand b cross join generate_series(0, 2) k;
insert into public.ad_metrics_daily (ad_account_id, campaign_id, date, spend, impressions)
select c.ad_account_id, c.id, current_date - g, 10000, 500 from public.ad_campaigns c cross join generate_series(1, 700) g;
insert into public.seo_sites (id, brand_id, domain) select pg_temp.vid('site', b.n), b.id, 'volume' || b.n || '.test' from v_brand b;
insert into public.invoices (id, brand_id, kind, number, amount, gst, total, status, issued_on, due_on, paid_on, sent_on)
select pg_temp.vid('invoice', i), b.id, 'tax_invoice', 'VOL-' || i, 1000000, 180000, 1180000,
       case when i % 8 = 0 then 'sent' else 'paid' end::public.invoice_status, current_date - i % 360, current_date - i % 360 + 15,
       case when i % 8 <> 0 then current_date - i % 360 end, current_date - i % 360
from generate_series(1, 480) i join v_brand b on b.n = i % 46;
insert into public.payments (id, invoice_id, amount, received_on)
select pg_temp.vid('payment', i), pg_temp.vid('invoice', i), 1180000, current_date - i % 360 from generate_series(1, 480) i where i % 8 <> 0;
insert into public.opportunities (id, code, company_name, source, owner_id, account_manager_id, stage, stage_entered_at, created_at)
select pg_temp.vid('deal', i), 'VOL-' || i, 'Volume Company ' || i, 'website',
       case when i % 5 = 0 then 'a0000000-0000-4000-8000-000000000006'::uuid else pg_temp.vid('person', 10 + i % 4) end,
       case when i % 4 = 0 then 'a0000000-0000-4000-8000-000000000008'::uuid else pg_temp.vid('person', 6 + i % 4) end,
       (array['lead', 'contacted', 'c1', 'lost', 'lost', 'active', 'active', 'nurture'])[1 + i % 8]::public.opp_stage,
       now() - make_interval(days => i % 300), now() - make_interval(days => i % 300)
from generate_series(1, 1000) i;
insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id, status)
select pg_temp.vid('project', i), 'VOL-P' || i, b.id, d.unit_id, d.id, 'Volume project ' || i, 'website',
       (select w.id from v_worker w where w.department_id = d.id and w.n = i % w.of), case when i % 3 = 0 then 'build' else 'done' end::public.project_status
from generate_series(1, 120) i join v_brand b on b.n = i % 46 join v_dept d on d.n = i % 7;
insert into public.project_members (id, project_id, person_id)
select pg_temp.vid('pm', i * 10 + k), pg_temp.vid('project', i), a.id
from generate_series(1, 120) i cross join generate_series(0, 2) k join v_all a on a.n = (i * 3 + k) % 60 on conflict do nothing;

-- ---- work ----------------------------------------------------------------------------------------------------------
insert into public.tasks (id, key, title, brand_id, project_id, unit_id, department_id, assigned_by, assignee_id, reviewer_id, status, due_at, created_at)
select pg_temp.vid('task', i), 'VOL-' || i, 'Volume task ' || i, case when i % 10 <> 0 then b.id end,
       case when i % 25 = 0 then pg_temp.vid('project', 1 + i % 120) end, d.unit_id, d.id, coalesce(w.manager_id, w.id), w.id, w.manager_id,
       (case when i % 12 = 0 then (array['assigned', 'in_progress', 'blocked', 'submitted', 'under_review', 'acknowledged'])[1 + pg_temp.rnd('ts', i, 6)]
             else 'closed' end)::public.task_status,
       case when i % 12 = 0 then now() + make_interval(days => pg_temp.rnd('td', i, 30) - 12) else now() - make_interval(hours => i / 4) end,
       now() - make_interval(hours => i / 4 + 200)
from generate_series(1, 30000) i
join v_dept d on d.n = pg_temp.rnd('dept', i, 7)
join v_worker w on w.department_id = d.id and w.n = pg_temp.rnd('who', i, w.of)
join v_brand b on b.n = pg_temp.rnd('brand', i, 46);
insert into public.daily_updates (id, person_id, work_date, completed, submitted_at, is_late, created_at)
select pg_temp.vid('update', a.n * 1000 + g), a.id, current_date - g, 'Volume work', (current_date - g)::timestamptz + interval '13 hours', g % 9 = 0,
       (current_date - g)::timestamptz + interval '12 hours'
from v_all a cross join generate_series(1, 250) g where a.n < 56;
insert into public.studio_items (id, brand_id, type, title, stage, owner_id, due_on, delivered_on, created_at)
select pg_temp.vid('studio', i), b.id, 'video', 'Volume item ' || i,
       (case when i % 10 = 0 then (array['brief', 'scheduled', 'edit', 'internal_review', 'client_review'])[1 + pg_temp.rnd('st', i, 5)] else 'delivered' end)::public.studio_stage,
       w.id, case when i % 10 = 0 then current_date + i % 14 - 4 else current_date - i / 11 end, case when i % 10 <> 0 then current_date - i / 11 end,
       now() - make_interval(days => i / 11 + 5)
from generate_series(1, 3800) i join v_brand b on b.n = pg_temp.rnd('sb', i, 46)
join v_worker w on w.code = 'studio' and w.n = pg_temp.rnd('so', i, w.of);
insert into public.content_items (id, brand_id, social_account_id, format, title, planned_publish_at, status, owner_id, designer_id, studio_item_id, created_at)
select pg_temp.vid('post', i), b.id, pg_temp.vid('social', b.n * 2 + i % 2), 'post', 'Volume post ' || i,
       now() + interval '20 days' - make_interval(mins => i * 25),
       (case when i * 25 < 20 * 1440 then (array['idea', 'brief', 'in_production', 'internal_review', 'approved', 'scheduled'])[1 + i % 6] else 'published' end)::public.content_status,
       w.id, s.id, case when i % 3 = 0 then pg_temp.vid('studio', 1 + pg_temp.rnd('ps', i, 3800)) end, now() - make_interval(mins => i * 25)
from generate_series(1, 21200) i join v_brand b on b.n = pg_temp.rnd('pb', i, 46)
join v_worker w on w.code = 'social_media' and w.n = pg_temp.rnd('po', i, w.of)
join v_worker s on s.code = 'studio' and s.n = pg_temp.rnd('pd', i, s.of);
insert into public.handoffs (id, from_department_id, to_department_id, brand_id, task_id, requested_by, due_on, status, created_at)
select pg_temp.vid('handoff', i), f.id, t.id, b.id, case when i % 2 = 0 then pg_temp.vid('task', i * 3) end, w.id, current_date + 20 - i / 6,
       (case when i <= 180 then (array['requested', 'accepted'])[1 + i % 2] else 'done' end)::public.handoff_status, now() - make_interval(hours => i * 4)
from generate_series(1, 1800) i join v_dept f on f.n = pg_temp.rnd('hf', i, 7) join v_dept t on t.n = (f.n + 1 + i % 6) % 7
join v_brand b on b.n = i % 46 join v_worker w on w.department_id = f.id and w.n = pg_temp.rnd('hw', i, w.of);
insert into public.blockers (id, task_id, project_id, brand_id, raised_by, owner_id, impact, status, created_at)
select pg_temp.vid('blocker', i), case when i % 5 < 3 then pg_temp.vid('task', i * 7) end, case when i % 5 = 3 then pg_temp.vid('project', 1 + i % 120) end,
       case when i % 5 = 4 or i % 2 = 0 then b.id end, w.id, w.manager_id, 'Volume blocker',
       (case when i % 7 = 0 then 'open' else 'resolved' end)::public.blocker_status, now() - make_interval(hours => i * 5)
from generate_series(1, 1500) i join v_brand b on b.n = i % 46
join (select id, manager_id, row_number() over (order by id) - 1 as n, count(*) over ()::int as of from v_worker) w on w.n = pg_temp.rnd('bw', i, w.of);
insert into public.decisions (id, title, owner_id, decider_id, required_by, brand_id, status, created_at)
select pg_temp.vid('decision', i), 'Volume decision ' || i, a.id, 'a0000000-0000-4000-8000-000000000002', current_date + 10 - i, b.id,
       case when i % 10 = 0 then 'open' else 'decided' end::public.decision_status, now() - make_interval(days => i)
from generate_series(1, 300) i join v_all a on a.n = i % 14 join v_brand b on b.n = i % 46;
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, brand_id, status)
select pg_temp.vid('meeting', i), (array['client_call', 'internal', 'shoot', 'internal'])[1 + i % 4]::public.meeting_kind, 'Volume meeting ' || i,
       now() + interval '14 days' - make_interval(hours => i * 2), now() + interval '14 days' - make_interval(hours => i * 2 - 1), a.id,
       case when i % 4 = 0 then b.id end, 'confirmed'
from generate_series(1, 4000) i join v_all a on a.n = pg_temp.rnd('mo', i, 60) join v_brand b on b.n = i % 46;
insert into public.meeting_participants (id, meeting_id, person_id)
select pg_temp.vid('mp', i * 10 + k), pg_temp.vid('meeting', i), a.id
from generate_series(1, 4000) i cross join generate_series(0, 2) k join v_all a on a.n = pg_temp.rnd('mw', i * 10 + k, 60) on conflict do nothing;
create temp table v_rule as select code, row_number() over (order by code) - 1 as n from public.alert_rules;

-- ---- alerts --------------------------------------------------------------------------------------------------------
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, brand_id, department_id, owner_id, rule_owner_id, severity, title, detail,
                           link_path, state, first_seen_at, last_seen_at, escalation_level, resolved_at)
select pg_temp.vid('alert', i), x.rule, 'volume:' || i, x.type, x.record, case when i % 3 = 0 then b.id end, d.id, w.id, w.id,
       (array['critical', 'high', 'medium', 'medium', 'low'])[1 + i % 5]::public.severity, 'Volume alert ' || i, 'Volume detail', '/tasks',
       (case when i % 20 = 0 then 'open' else 'auto_resolved' end)::public.alert_state, now() - make_interval(mins => i * 30), now(),
       case when i % 4 = 0 then 1 + i % 3 else 0 end, case when i % 20 <> 0 then now() end
from generate_series(1, 12000) i
join v_dept d on d.n = pg_temp.rnd('ad', i, 7) join v_worker w on w.department_id = d.id and w.n = pg_temp.rnd('aw', i, w.of)
join v_brand b on b.n = pg_temp.rnd('ab', i, 46)
cross join lateral (select pg_temp.rnd('at', i, 100) as r) r
cross join lateral (select case when r.r < 40 then 'task_overdue' when r.r < 50 then 'daily_update_missing' when r.r < 60 then 'remark_overdue'
                                when r.r < 65 then 'blocker_unowned' when r.r < 70 then 'handoff_not_accepted' when r.r < 76 then 'brand_health_red'
                                when r.r < 84 then 'deal_stuck' when r.r < 89 then 'studio_item_late' when r.r < 93 then 'qc_skipped'
                                when r.r < 97 then 'roas_below_floor' else 'invoice_unpaid' end as rule,
                           case when r.r < 40 then 'task' when r.r < 50 then 'person' when r.r < 60 then 'thread' when r.r < 65 then 'blocker'
                                when r.r < 70 then 'handoff' when r.r < 76 then 'brand' when r.r < 84 then 'opportunity' when r.r < 89 then 'studio_item'
                                when r.r < 93 then 'content_item' when r.r < 97 then 'ad_account' else 'invoice' end as type,
                           case when r.r < 40 then pg_temp.vid('task', 1 + pg_temp.rnd('ar', i, 30000)) when r.r < 50 then w.id
                                when r.r < 60 then pg_temp.vid('thread', 1 + pg_temp.rnd('ar', i, 7000)) when r.r < 65 then pg_temp.vid('blocker', 1 + pg_temp.rnd('ar', i, 1500))
                                when r.r < 70 then pg_temp.vid('handoff', 1 + pg_temp.rnd('ar', i, 1800)) when r.r < 76 then b.id
                                when r.r < 84 then pg_temp.vid('deal', 1 + pg_temp.rnd('ar', i, 1000)) when r.r < 89 then pg_temp.vid('studio', 1 + pg_temp.rnd('ar', i, 3800))
                                when r.r < 93 then pg_temp.vid('post', 1 + pg_temp.rnd('ar', i, 21200)) when r.r < 97 then pg_temp.vid('ads', b.n)
                                else pg_temp.vid('invoice', 1 + pg_temp.rnd('ar', i, 480)) end as record) x;
insert into public.alert_events (id, alert_id, kind, at)
select pg_temp.vid('ae', i * 2 + k), pg_temp.vid('alert', i), (array['raised', 'auto_resolved'])[1 + k], now() - make_interval(mins => i * 30 - k)
from generate_series(1, 12000) i cross join generate_series(0, 1) k;

-- ---- remarks -------------------------------------------------------------------------------------------------------
create temp table v_page as select p.page_key, row_number() over (order by p.page_key) - 1 as n, count(*) over ()::int as of from threads.pages() p;
insert into public.threads (id, record_type, record_id, page_key, anchor, record_label, brand_id, type, assignee_id, due_at, status, last_message_at,
                            message_count, created_at, created_by)
select pg_temp.vid('thread', i), x.type, x.record, case when x.type = 'page' then pg.page_key else x.page end,
       case when x.type = 'kpi' then 'kpi:DLV-01' end, 'Volume record ' || i, case when x.type in ('task', 'brand', 'content_item') then b.id end, 'question',
       a.id, now() - make_interval(hours => i), (case when i % 10 = 0 then 'open' else 'resolved' end)::public.thread_status,
       now() - make_interval(mins => i * 60), 4, now() - make_interval(mins => i * 60 + 300), c.id
from generate_series(1, 7000) i
join v_all a on a.n = pg_temp.rnd('ta', i, 60) join v_all c on c.n = (a.n + 1 + i % 50) % 60
join v_brand b on b.n = case when i % 90 = 0 then 0 else pg_temp.rnd('tb', i, 46) end
join v_page pg on pg.n = i % pg.of
cross join lateral (select pg_temp.rnd('tt', i, 100) as r) r
cross join lateral (select case when r.r < 45 then 'task' when r.r < 60 then 'brand' when r.r < 68 then 'content_item' when r.r < 76 then 'studio_item'
                                when r.r < 79 then 'project' when r.r < 83 then 'page' when r.r < 87 then 'kpi' when r.r < 89 then 'meeting'
                                when r.r < 92 then 'daily_update' when r.r < 95 then 'alert' when r.r < 97 then 'opportunity' when r.r < 98 then 'invoice'
                                when r.r < 99 then 'blocker' else 'handoff' end as type,
                           case when r.r < 45 then pg_temp.vid('task', 1 + pg_temp.rnd('tr', i, 30000)) when r.r < 60 then b.id
                                when r.r < 68 then pg_temp.vid('post', 1 + pg_temp.rnd('tr', i, 21200)) when r.r < 76 then pg_temp.vid('studio', 1 + pg_temp.rnd('tr', i, 3800))
                                when r.r < 79 then pg_temp.vid('project', 1 + pg_temp.rnd('tr', i, 120)) when r.r < 83 then null
                                when r.r < 87 then case when i % 2 = 0 then a.id else (select d.id from v_dept d where d.n = i % 7) end
                                when r.r < 89 then pg_temp.vid('meeting', 1 + pg_temp.rnd('tr', i, 4000))
                                when r.r < 92 then pg_temp.vid('update', pg_temp.rnd('tr', i, 56) * 1000 + 1 + i % 250)
                                when r.r < 95 then pg_temp.vid('alert', 1 + pg_temp.rnd('tr', i, 12000)) when r.r < 97 then pg_temp.vid('deal', 1 + pg_temp.rnd('tr', i, 1000))
                                when r.r < 98 then pg_temp.vid('invoice', 1 + pg_temp.rnd('tr', i, 480)) when r.r < 99 then pg_temp.vid('blocker', 1 + pg_temp.rnd('tr', i, 1500))
                                else pg_temp.vid('handoff', 1 + pg_temp.rnd('tr', i, 1800)) end as record,
                           case when r.r < 45 then 'tasks' when r.r < 60 then 'brands' else 'tasks' end as page) x;
insert into public.thread_messages (id, thread_id, author_id, body, kind, created_at)
select pg_temp.vid('message', t.i * 4 + k), pg_temp.vid('thread', t.i), a.id, 'Volume message ' || k, 'message', now() - make_interval(mins => t.i * 60 + 60 * (3 - k))
from generate_series(1, 7000) t(i) cross join generate_series(0, 3) k join v_all a on a.n = pg_temp.rnd('ma', t.i * 4 + k, 60);
insert into public.thread_participants (thread_id, person_id, role, last_read_at)
select t.id, t.created_by, 'raiser'::public.participant_role, now() - interval '30 days' from public.threads t where t.record_label like 'Volume record %'
union all
select t.id, t.assignee_id, 'assignee', null from public.threads t where t.record_label like 'Volume record %'
on conflict do nothing;
insert into public.notifications (id, recipient_id, kind, reason, title, link_path, record_type, record_id, thread_id, alert_id, actor_id, read_at, created_at)
select pg_temp.vid('note', i), a.id, case when i % 3 = 0 then 'alert_escalated' else 'thread_message' end, 'participant', 'Volume notification ' || i, '/tasks', 'task',
       pg_temp.vid('task', 1 + pg_temp.rnd('nr', i, 30000)), case when i % 3 <> 0 then pg_temp.vid('thread', 1 + pg_temp.rnd('nt', i, 7000)) end,
       case when i % 3 = 0 then pg_temp.vid('alert', 1 + pg_temp.rnd('na', i, 12000)) end, case when i % 3 <> 0 then c.id end,
       case when i % 12 <> 0 then now() end, now() - make_interval(mins => i * 4)
from generate_series(1, 96000) i join v_all a on a.n = i % 60 join v_all c on c.n = pg_temp.rnd('nc', i, 60);

-- ---- access requests: 2,000 wait, 1,000 are decided -----------------------------------------------------------------
insert into public.access_requests (id, person_id, scope_type, scope_id, reason, status, decider_id, decided_at, created_at)
select pg_temp.vid('access', x.i), x.person, 'brand', x.brand, 'Volume reason ' || x.i,
       (case when x.i <= 2000 then 'pending' when x.i % 3 = 0 then 'declined' else 'approved' end)::public.access_status,
       case when x.i > 2000 then 'a0000000-0000-4000-8000-000000000002'::uuid end, case when x.i > 2000 then now() end, now() - make_interval(mins => x.i::int * 30)
from (select row_number() over (order by k, b.n, w.id) as i, w.id as person, b.id as brand
      from generate_series(1, 2) k cross join v_all w cross join v_brand b) x
where x.i <= 3000;

-- ---- hiring --------------------------------------------------------------------------------------------------------
insert into public.requisitions (id, department_id, role_title, status, requested_by)
select pg_temp.vid('requisition', i), d.id, 'Volume role ' || i, case when i % 3 = 0 then 'open' else 'filled' end::public.requisition_status, 'a0000000-0000-4000-8000-000000000011'
from generate_series(1, 40) i join v_dept d on d.n = i % 7;
insert into public.candidates (id, requisition_id, name, stage)
select pg_temp.vid('candidate', i), pg_temp.vid('requisition', 1 + i % 40), 'Volume Candidate ' || i, 'screened' from generate_series(1, 800) i;

-- ---- scopes and their months, the way of the deals, ads and pitches (P5 A1) --------------------------------------------
insert into public.sows (id, brand_id, version, status, start_on, signed_on)
select pg_temp.vid('sow', b.n), b.id, 1000 + b.n, 'signed', current_date - 200, current_date - 200 from v_brand b;
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, unit)
select pg_temp.vid('sow line', b.n * 100 + s.n), pg_temp.vid('sow', b.n), s.id, 'Volume line ' || s.n, 12, 'pieces'
from v_brand b cross join (select id, row_number() over (order by code) as n from public.services) s;
insert into public.monthly_deliverables (id, brand_id, sow_item_id, month, planned_qty, delivered_qty)
select pg_temp.vid('sow month', (b.n * 100 + s) * 10 + m), b.id, pg_temp.vid('sow line', b.n * 100 + s), (date_trunc('month', current_date::timestamp) - make_interval(months => m))::date, 12, (b.n + s) % 13
from v_brand b cross join generate_series(1, (select count(*)::int from public.services)) s cross join generate_series(0, 5) m;
insert into public.opportunity_stage_history (opportunity_id, from_stage, to_stage, changed_at)
select o.id, lag(p.s) over (partition by o.id order by p.i), p.s, o.created_at + make_interval(hours => p.i::int)
from public.opportunities o cross join lateral unnest(case o.stage when 'lead' then '{lead}' when 'contacted' then '{lead,contacted}' when 'c1' then '{lead,contacted,c1}' when 'lost' then '{lead,contacted,c1,c2,lost}'
       when 'nurture' then '{lead,contacted,nurture}' else '{lead,contacted,c1,c2,growth_plan,proposal,pro_forma,payment,sow,onboarding,active}' end::public.opp_stage[]) with ordinality p(s, i)
where o.code like 'VOL-%';
insert into public.ad_creatives (id, ad_account_id, external_ad_id, name)
select pg_temp.vid('ad', x.n * 100 + i), x.id, 'vol-' || x.n || '-' || i, 'Volume ad ' || i from (select id, row_number() over (order by id) as n from public.ad_accounts) x cross join generate_series(1, 40) i;
update public.handoffs h set ad_creative_id = x.id from (
  select h2.id as handoff, c.id, row_number() over (partition by c.id order by h2.id) as n from public.handoffs h2 join v_dept d on d.id = h2.to_department_id and d.code = 'studio'
  join lateral (select c.id from public.ad_creatives c join public.ad_accounts a on a.id = c.ad_account_id where a.brand_id = h2.brand_id order by md5(c.id::text || h2.id::text) limit 1) c on true) x
where x.handoff = h.id and x.n = 1;
insert into public.service_pitches (id, brand_id, department_id, pitched_by, pitched_on, outcome)
select pg_temp.vid('pitch', b.n * 100 + d.n * 10 + k), b.id, d.id, b.account_manager_id, current_date - k * 40, (array['waiting', 'declined', 'accepted'])[1 + k]::public.pitch_outcome
from v_brand b cross join v_dept d cross join generate_series(0, 2) k;
commit;
set client_min_messages = error;
analyze;
select 'people' as loaded, count(*) from public.people union all select 'brands', count(*) from public.brands
union all select 'tasks', count(*) from public.tasks union all select 'daily_updates', count(*) from public.daily_updates
union all select 'threads', count(*) from public.threads union all select 'thread_messages', count(*) from public.thread_messages
union all select 'notifications', count(*) from public.notifications
union all select 'alerts', count(*) from public.alerts union all select 'alerts open', count(*) from public.alerts where state = 'open'
union all select 'content_items', count(*) from public.content_items union all select 'studio_items', count(*) from public.studio_items
union all select 'access requests', count(*) from public.access_requests union all select 'handoffs', count(*) from public.handoffs union all select 'blockers', count(*) from public.blockers;

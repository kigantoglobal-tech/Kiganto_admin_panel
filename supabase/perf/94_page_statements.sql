-- P5 speed: the statements of the pages, as each of the 14 roles, with RLS on, on the volume of 93_volume.sql.
--
--   docker exec -i <container> psql -U postgres -d postgres < supabase/perf/94_page_statements.sql
--   (echo '\set part threads'; cat ...) | ...      only the statements whose name starts with it
--   (echo '\set roles 1,2,3'; cat ...) | ...       only these of the 14 (numbers in pg_who below)
--
-- Each statement is what the loader in web/src asks, written as PostgREST sends it (embedded records as lateral joins). It
-- runs twice and the quicker time counts, so a cold cache is not measured; one that takes over 2 seconds is not run again.
-- The hosted limit is 8 seconds. Goal: 300 ms, none over 1,000 ms. Ends with an
-- error when one is over the goal and `\set strict yes` was given. Without the volume it says so and does nothing.
-- It writes nothing: all in one transaction that is rolled back.
\set ON_ERROR_STOP 1
\if :{?part}
\else
  \set part ''
\endif
\if :{?roles}
\else
  \set roles '1,2,3,4,5,6,7,8,9,10,11,12,13,14'
\endif
\if :{?strict}
\else
  \set strict ''
\endif
select (select count(*) from public.tasks) >= 30000 as volume \gset
\if :volume
\else
  \echo '94_page_statements: skipped (load 93_volume.sql first)'
  \quit
\endif
begin;
select set_config('perf.part', :'part', true) as part, set_config('perf.roles', :'roles', true) as roles \gset
create temp table pg_who (n int primary key, who text, id uuid) on commit drop;
insert into pg_who values
  (1, 'founder', 'a0000000-0000-4000-8000-000000000001'), (2, 'bus_head', 'a0000000-0000-4000-8000-000000000002'),
  (3, 'dm_head', 'a0000000-0000-4000-8000-000000000003'), (4, 'op_head', 'a0000000-0000-4000-8000-000000000004'),
  (5, 'sales_hd', 'a0000000-0000-4000-8000-000000000005'), (6, 'sales_ex', 'a0000000-0000-4000-8000-000000000006'),
  (7, 'sales_op', 'a0000000-0000-4000-8000-000000000007'), (8, 'acc_man', 'a0000000-0000-4000-8000-000000000008'),
  (9, 'team_ld', 'a0000000-0000-4000-8000-000000000009'), (10, 'employee', 'a0000000-0000-4000-8000-000000000010'),
  (11, 'hr', 'a0000000-0000-4000-8000-000000000011'), (12, 'talent', 'a0000000-0000-4000-8000-000000000012'),
  (13, 'finance', 'a0000000-0000-4000-8000-000000000013'), (14, 'portal_ad', 'a0000000-0000-4000-8000-000000000014');

create function pg_temp.person(p_column text, p_as text) returns text language sql as $$
  select format('left join lateral (select row_to_json(p.*) as j from (select x.id, x.full_name, x.display_name from public.people x where x.id = t.%s) p) %s on true',
                p_column, p_as) $$;
create function pg_temp.parent(p_table text, p_columns text, p_column text, p_as text) returns text language sql as $$
  select format('left join lateral (select row_to_json(p.*) as j from (select %s from public.%s x where x.id = t.%s) p) %s on true',
                p_columns, p_table, p_column, p_as) $$;

create temp table pg_what (n int generated always as identity, name text primary key, q text not null) on commit drop;
insert into pg_what (name, q) values
  -- home
  ('home my update', $q$select b.* from public.daily_update_board(current_date, current_date) b where b.person_id = {me}$q$),
  ('home my update, own row', $q$select u.* from public.daily_updates_public u where u.person_id = {me} and u.work_date = current_date - 1$q$),
  ('home my alerts', $q$select t.id, t.rule_code, t.severity, t.state, t.title, t.detail, t.link_path, t.link_query, t.first_seen_at from public.alerts t
     where t.owner_id = {me} and t.state in ('open', 'acknowledged', 'snoozed') order by t.first_seen_at limit 500$q$),
  -- the blocks of the home, and /departments (P5 L3)
  ('home block alerts', $q$select public.home_alerts() as a$q$),
  ('home block work', $q$select public.home_work() as a$q$),
  ('home block meetings', $q$select public.home_meetings() as a$q$),
  ('home block decisions', $q$select public.home_decisions() as a$q$),
  ('home block brand cards', $q$select public.home_brands_cards() as a$q$),
  ('home block all brand cards', $q$select public.home_brands_cards(200) as a$q$),
  ('home block fee months', $q$select t.* from public.home_fee_months() t$q$),
  ('home block cross-sell', $q$select public.home_cross_sell() as a$q$),
  ('home block departments', $q$select t.* from public.departments_overview() t$q$),
  ('home block team', $q$select t.* from public.department_team((select d.id from public.departments d where d.code = 'social_media')) t$q$),
  -- updates
  ('updates board 7 days', $q$select b.* from public.daily_update_board(current_date - 6, current_date) b$q$),
  ('updates weekly', $q$select b.* from public.weekly_summary_board(4) b$q$),
  -- the Performance page (its sums are worked out at night: kpi.compute_people())
  ('performance people', $q$select t.* from public.performance_people() t$q$),
  ('performance scores', $q$select public.performance_scores()$q$),
  -- access requests
  ('access requests page', $q$select t.* from public.access_requests_overview() t$q$),
  ('access requests table', $q$select t.id, t.person_id, t.status from public.access_requests t where t.status = 'pending'$q$),
  -- inbox and the Remarks list
  ('threads inbox list', $q$select t.* from public.threads t order by t.last_message_at desc nulls last limit 300$q$),
  ('threads inbox mine', $q$select t.thread_id, t.role from public.thread_participants t where t.person_id = {me}$q$),
  ('threads inbox latest', $q$select t.* from public.thread_messages t
     where t.thread_id = any (array(select x.id from vol_thread x where x.who = {me} order by x.at desc limit 150)::uuid[]) and t.kind = 'message'
       and t.created_at >= now() - interval '300 days' order by t.created_at desc limit 1000$q$),
  ('threads inbox search', $q$select t.thread_id from public.thread_messages t where t.kind = 'message' and t.removed_at is null and t.body ilike '%message 3%' limit 300$q$),
  ('threads my remarks', $q$select t.* from public.threads t where t.assignee_id = {me} and t.status in ('open', 'reopened')$q$),
  -- one chat
  ('threads brand chat', $q$select t.* from public.threads t where t.record_type = 'brand' and t.record_id = {brand} order by t.created_at limit 100$q$),
  ('threads brand chat messages', $q$select t.* from public.thread_messages t
     where t.thread_id = any (array(select x.id from vol_brand_thread x)) order by t.created_at limit 1000$q$),
  ('threads brand chat people', $q$select t.* from public.thread_participants t where t.thread_id = any (array(select x.id from vol_brand_thread x))$q$),
  ('threads one', $q$select t.* from public.threads t where t.id = (select x.id from vol_brand_thread x limit 1)$q$),
  ('threads badges 200', $q$select b.* from public.thread_badges_for((select k from vol_keys)) b$q$),
  ('threads brand history', $q$select t.id, t.type, t.record_type, t.record_label, t.created_at, t.resolved_at, a.j, b.j as j2 from public.threads t $q$
     || pg_temp.person('created_by', 'a') || ' ' || pg_temp.person('resolved_by', 'b') || $q$ where t.brand_id = {brand} order by t.created_at desc limit 201$q$),
  -- alerts
  ('alerts my_alerts', $q$select a.* from public.my_alerts() a$q$),
  ('alerts badges 200', $q$select b.* from public.alert_badges_for((select k from vol_keys)) b$q$),
  ('alerts brand open', $q$select t.id, t.title, t.detail, t.severity, t.state, t.first_seen_at from public.alerts t
     where t.brand_id = {brand} and t.state in ('open', 'acknowledged', 'snoozed') order by t.severity, t.first_seen_at limit 20$q$),
  ('alerts brand history', $q$select t.id, t.title, t.detail, t.severity, t.first_seen_at, t.resolved_at, a.j from public.alerts t $q$
     || pg_temp.person('resolved_by', 'a') || $q$ where t.brand_id = {brand} order by t.first_seen_at desc limit 201$q$),
  -- content, Studio
  ('content month', $q$select t.id, t.title, t.format, t.status, t.brand_id, t.social_account_id, t.planned_publish_at, t.owner_id, a.j, b.j as j2, c.j as j3 from public.content_items t $q$
     || pg_temp.parent('brands', 'x.id, x.slug, x.name, x.kind', 'brand_id', 'a') || ' ' || pg_temp.person('owner_id', 'b') || ' '
     || pg_temp.parent('social_accounts', 'x.id, x.platform, x.handle', 'social_account_id', 'c')
     || $q$ where t.planned_publish_at >= now() - interval '28 days' and t.planned_publish_at < now() and t.status <> 'cancelled'
       order by t.planned_publish_at, t.created_at limit 500$q$),
  ('content one', $q$select t.*, s.j from public.content_items t $q$ || pg_temp.parent('studio_items', 'x.id, x.title, x.stage', 'studio_item_id', 's')
     || $q$ where t.id = (select x.id from vol_post x)$q$),
  ('studio board', $q$select t.id, t.title, t.type, t.stage, t.brand_id, t.due_on, a.j, b.j as j2, c.j as j3 from public.studio_items t $q$
     || pg_temp.parent('brands', 'x.id, x.slug, x.name', 'brand_id', 'a') || ' ' || pg_temp.person('owner_id', 'b') || ' '
     || pg_temp.parent('sow_items', 'x.id, x.deliverable', 'sow_item_id', 'c')
     || $q$ where t.stage not in ('delivered', 'cancelled') or (t.stage = 'delivered' and t.delivered_on >= current_date - 30)
       order by t.delivered_on desc nulls first, t.due_on, t.created_at limit 300$q$),
  ('studio choices of a brand', $q$select t.id, t.title from public.studio_items t where t.brand_id = {brand} and t.stage <> 'cancelled' order by t.due_on desc limit 200$q$),
  -- handoffs, blockers, decisions
  ('handoffs waiting', $q$select t.id, t.status, t.due_on, a.j, b.j as j2, c.j as j3, d.j as j4, e.j as j5 from public.handoffs t $q$
     || pg_temp.parent('departments', 'x.id, x.name', 'from_department_id', 'a') || ' ' || pg_temp.parent('brands', 'x.id, x.slug, x.name', 'brand_id', 'b') || ' '
     || pg_temp.parent('tasks', 'x.id, x.key, x.title', 'task_id', 'c') || ' ' || pg_temp.parent('studio_items', 'x.id, x.title, x.stage', 'studio_item_id', 'd') || ' '
     || pg_temp.person('requested_by', 'e') || $q$ where t.status in ('requested', 'accepted') order by t.due_on, t.created_at limit 200$q$),
  ('handoffs all', $q$select t.id, t.status, t.due_on, c.j from public.handoffs t $q$ || pg_temp.parent('tasks', 'x.id, x.key, x.title', 'task_id', 'c')
     || $q$ order by t.due_on, t.created_at limit 200$q$),
  ('blockers open', $q$select t.*, a.j, b.j as j2, c.j as j3, d.j as j4 from public.blockers t $q$
     || pg_temp.parent('tasks', 'x.id, x.key, x.title', 'task_id', 'a') || ' ' || pg_temp.parent('brands', 'x.id, x.slug, x.name', 'brand_id', 'b') || ' '
     || pg_temp.parent('projects', 'x.id, x.code, x.name', 'project_id', 'c') || ' ' || pg_temp.person('owner_id', 'd')
     || $q$ where t.status = 'open' order by t.created_at limit 200$q$),
  ('decisions open', $q$select t.*, a.j from public.decisions t $q$ || pg_temp.parent('brands', 'x.id, x.slug, x.name', 'brand_id', 'a') || $q$ where t.status = 'open' limit 200$q$),
  -- calendar
  ('meetings week, team', $q$select t.id, t.kind, t.title, t.starts_at, t.ends_at, t.status, a.j, m.j as j2 from public.meetings t $q$ || pg_temp.person('organizer_id', 'a')
     || $q$ left join lateral (select json_agg(y) as j from (select x.id, x.response, x.removed_at, z.j from public.meeting_participants x
              left join lateral (select row_to_json(p.*) as j from (select q.id, q.full_name from public.people q where q.id = x.person_id) p) z on true
              where x.meeting_id = t.id) y) m on true
     where t.starts_at < now() + interval '7 days' and t.ends_at > now() order by t.starts_at limit 300$q$),
  ('meetings week, mine', $q$select t.id, t.kind, t.title, t.starts_at from public.meetings t
     join lateral (select x.id from public.meeting_participants x where x.meeting_id = t.id and x.person_id = {me} and x.removed_at is null) m on true
     where t.starts_at < now() + interval '7 days' and t.ends_at > now() order by t.starts_at limit 300$q$),
  -- tasks, brands
  ('tasks team', $q$select t.id, t.key, t.title, t.status, t.due_at, a.j, b.j as j2 from public.tasks t $q$ || pg_temp.person('assignee_id', 'a') || ' '
     || pg_temp.parent('brands', 'x.name', 'brand_id', 'b') || $q$ where t.assignee_id <> {me} and t.status not in ('closed', 'cancelled') order by t.due_at, t.key limit 200$q$),
  ('brands list', $q$select t.id, t.slug, t.name, t.health, a.j from public.brands t $q$ || pg_temp.person('account_manager_id', 'a') || $q$ order by t.name limit 501$q$),
  ('brands services', $q$select t.* from public.contract_services_public t limit 1000$q$),
  ('brands closed contracts', $q$select t.id from public.contracts_public t where t.status in ('ended', 'cancelled') limit 1000$q$),
  ('brands delivery', $q$select t.* from public.brands_delivery() t$q$),
  -- agency
  ('ads accounts', $q$select t.* from public.ads_accounts() t$q$),
  ('ads days', $q$select t.date, t.spend from public.ad_metrics_daily t where t.ad_account_id = (select x.id from vol_ads x) and t.date >= current_date - 30$q$),
  ('social days', $q$select t.date, t.followers from public.social_metrics_daily t where t.social_account_id = (select x.id from vol_social x) order by t.date desc limit 400$q$),
  ('seo sites', $q$select t.*, a.j from public.seo_sites t $q$ || pg_temp.parent('brands', 'x.id, x.slug, x.name', 'brand_id', 'a') || $q$ limit 1000$q$),
  -- sales, billing, hiring
  ('sales pipeline', $q$select t.id, t.code, t.company_name, t.stage from public.opportunities t where t.stage in ('lead', 'contacted', 'c1') and t.duplicate_of is null order by t.stage_entered_at, t.code limit 501$q$),
  ('billing invoices', $q$select t.id, t.number, t.status, t.total, a.j, m.j as j2 from public.invoices t $q$ || pg_temp.parent('brands', 'x.id, x.slug, x.name', 'brand_id', 'a')
     || $q$ left join lateral (select json_agg(y) as j from (select x.id, x.amount from public.payments x where x.invoice_id = t.id) y) m on true
       where a.j is not null order by t.period_month desc nulls last, t.created_at desc limit 500$q$),
  ('billing payments of a month', $q$select t.id, t.amount, a.j from public.payments t join lateral (select row_to_json(p.*) as j from (select x.id, x.number from public.invoices x where x.id = t.invoice_id) p) a on true
     where t.cancelled_at is null and t.received_on >= current_date - 30 order by t.received_on desc limit 500$q$),
  ('billing contracts', $q$select t.id, t.number, t.status, a.j from public.contracts t $q$ || pg_temp.parent('brands', 'x.id, x.slug, x.name', 'brand_id', 'a') || $q$ where t.status = 'active' order by t.renewal_on limit 500$q$),
  ('hiring candidates', $q$select t.id, t.name, t.stage, a.j from public.candidates t $q$ || pg_temp.parent('requisitions', 'x.id, x.role_title, x.status', 'requisition_id', 'a')
     || $q$ where t.stage not in ('rejected', 'withdrawn') order by t.stage_at desc nulls last, t.id limit 300$q$),
  -- shell
  ('notifications list', $q$select t.* from public.notifications t where t.recipient_id = {me} and t.done_at is null order by t.created_at desc limit 50$q$),
  ('search', $q$select t.* from public.search_records('volume', 10) t$q$);
-- the tiles of a person's own home, one by one
insert into pg_what (name, q)
select 'home tile ' || x.tile, format('select public.home_section(array[%L], %L, null, 5) as a where %L = any (%L::text[])', x.tile, x.tile, '{role}', array_agg(x.role))
from (select t.tile, unnest(t.roles) as role from private.home_tiles() t) x group by x.tile order by x.tile;
-- brands, sales, content, studio and ads (P5 A1); a role that is refused is not asked
insert into pg_what (name, q) values
  ('page pitch log', $q$select t.*, a.j, b.j as j2 from public.service_pitches t $q$ || pg_temp.parent('brands', 'x.id, x.slug, x.name', 'brand_id', 'a') || ' ' || pg_temp.parent('departments', 'x.id, x.code, x.name', 'department_id', 'b')
     || $q$ where t.outcome <> 'cancelled' order by t.pitched_on desc limit 200$q$),
  ('page deliverables of a team', $q$select f.* from (select 1 where '{role}' <> 'sales_ops') g cross join lateral public.department_deliverables('studio') f$q$),
  ('page ads to replace', $q$select t.* from public.ad_replacements() t$q$),
  ('page sales funnel', $q$select f.* from (select 1 where '{role}' in ('founder', 'business_head', 'sales_head', 'sales_ops', 'sales_exec', 'account_manager', 'finance')) g cross join lateral public.sales_funnel() f$q$);
-- the strip of figures in one call, as components/home/tiles.ts ROLE_FIGURES asks for it
insert into pg_what (name, q)
select 'home tile figures ' || x.what, format('select public.home_section(%L) as a where %L = any (%L::text[])', x.tiles, '{role}', x.roles)
from (values ('company', '{brands-active,unit-revenue,spend-today,unit-overdue,scope-blocked,scope-alerts,decisions-open}', '{founder,business_head}'),
             ('lead', '{scope-open,scope-brands,scope-overdue,scope-blocked,scope-alerts,my-review}', '{digital_marketing_head,operations_head,team_lead}'),
             ('own', '{my-open,scope-brands,my-overdue,my-blocked,scope-alerts,my-review}', '{sales_head,sales_ops,sales_exec,account_manager,employee,hr,talent,finance}'),
             ('admin', '{people-mapped,people-setup}', '{portal_admin}')) x(what, tiles, roles);

-- What a page has in hand before it asks: keys and ids. Read as the owner, handed over as plain rows.
create temp table vol_brand_thread on commit drop as
  select t.id from public.threads t where t.record_type = 'brand' and t.record_id = (select id from public.brands order by slug limit 1) order by t.created_at limit 100;
create temp table vol_thread on commit drop as
  select p.person_id as who, t.id, t.last_message_at as at from public.threads t join public.thread_participants p on p.thread_id = t.id;
create temp table vol_keys on commit drop as
  select jsonb_agg(jsonb_build_object('record_type', x.t, 'record_id', x.id)) as k
  from (select 'task' as t, id from (select id from public.tasks order by due_at desc limit 100) a union all select 'brand', id from public.brands
        union all select 'content_item', id from (select id from public.content_items order by planned_publish_at desc limit 54) b) x;
create temp table vol_post on commit drop as select id from public.content_items where studio_item_id is not null order by planned_publish_at limit 1;
create temp table vol_ads on commit drop as select id from public.ad_accounts order by name limit 1;
create temp table vol_social on commit drop as select id from public.social_accounts order by handle limit 1;
grant select on vol_brand_thread, vol_thread, vol_keys, vol_post, vol_ads, vol_social to authenticated;

create temp table pg_time (n int, who int, ms numeric, rows bigint, primary key (n, who)) on commit drop;
do $$
declare
  w record; q record; v text; t0 timestamptz; ms numeric; v_rows bigint; v_brand uuid := (select id from public.brands order by slug limit 1);
begin
  set local client_min_messages = error;
  for w in select x.*, p.role from pg_who x join public.people p on p.id = x.id where x.n = any (string_to_array(current_setting('perf.roles'), ',')::int[]) order by x.n loop
    for q in select * from pg_what where name like current_setting('perf.part') || '%' order by n loop
      continue when q.name like 'home tile%' and strpos(q.q, w.role::text) = 0;
      v := format('select count(*) from (select row_to_json(z.*)::text as r from (%s) z) y where length(y.r) > 0',
                  replace(replace(replace(q.q, '{me}', quote_literal(w.id) || '::uuid'), '{brand}', quote_literal(v_brand) || '::uuid'), '{role}', w.role::text));
      ms := null;
      begin
        perform set_config('request.jwt.claims', json_build_object('sub', w.id, 'role', 'authenticated')::text, true);
        set local role authenticated;
        for i in 1 .. 2 loop
          exit when ms > 2000;
          t0 := clock_timestamp();
          execute v into v_rows;
          ms := least(ms, extract(epoch from clock_timestamp() - t0) * 1000);
        end loop;
        reset role;
      end;
      insert into pg_time values (q.n, w.n, round(ms), v_rows);
    end loop;
  end loop;
end $$;
\pset null '-'
\pset footer off
\echo 'Milliseconds, by role'
select q.name as statement, max(t.ms) as worst,
       max(t.ms) filter (where t.who = 1) as founder, max(t.ms) filter (where t.who = 2) as bus_head, max(t.ms) filter (where t.who = 3) as dm_head,
       max(t.ms) filter (where t.who = 4) as op_head, max(t.ms) filter (where t.who = 5) as sales_hd, max(t.ms) filter (where t.who = 6) as sales_ex,
       max(t.ms) filter (where t.who = 7) as sales_op, max(t.ms) filter (where t.who = 8) as acc_man, max(t.ms) filter (where t.who = 9) as team_ld,
       max(t.ms) filter (where t.who = 10) as employee, max(t.ms) filter (where t.who = 11) as hr, max(t.ms) filter (where t.who = 12) as talent,
       max(t.ms) filter (where t.who = 13) as finance, max(t.ms) filter (where t.who = 14) as portal_ad
from pg_time t join pg_what q using (n) group by q.n, q.name order by q.n;
\echo 'Rows, by role'
select q.name as statement, string_agg(t.rows::text, ' ' order by t.who) as rows from pg_time t join pg_what q using (n) group by q.n, q.name order by q.n;
select set_config('perf.strict', :'strict', true) as strict \gset
do $$
declare n int := (select count(*) from pg_time where ms > 300); m int := (select count(*) from pg_time where ms > 1000);
begin
  if n > 0 and current_setting('perf.strict') = 'yes' then
    raise exception '% answers over 300 ms, % over 1,000 ms', n, m;
  end if;
  raise notice 'answers over 300 ms: %, over 1,000 ms: %', n, m;
end $$;
rollback;

-- P5 L3 (tools/briefs_this_pc/look-home-kpis.md §3, 3b, 3c and 5b): the blocks of the prototype's homes, one call each, and
-- the page /departments. Reading only; no table, column or policy changes and nobody reads more than before:
--
--   * they are security invoker: RLS and the closed columns decide every row (docs/04). The two new helpers with the
--     owner's rights ask first what the caller may see: the fees are the Founder's and the Business Head's, the services of
--     a brand are told to whoever can open the brand;
--   * what is not known is null and is counted beside the number, never 0 (G-10); a ratio is a sum over a sum of the same
--     accounts (G-11); money is in paise (G-08);
--   * names of branches and departments come from their tables, with their codes beside them.
--
--   home_alerts          open alerts in my scope, the critical first           every home
--   home_work            needs attention first, or my work soonest first       every home
--   home_meetings        my next meetings                                      every home
--   home_decisions       decisions required, or those I raised                 who raises or decides
--   home_brands_cards    one card per brand with its accounts                  every home with brands, and /brands
--   home_fee_months      monthly fees by branch, month by month                Founder, Business Head
--   home_cross_sell      brands that miss a branch, and what to pitch          Founder, Business Head
--   departments_overview, department_team   the departments of my scope        the heads, the Team Lead, the two

-- ---- The order of departments -----------------------------------------------------------------------------------------
-- 20261228010000_49_branches makes it; here only for a database without that file, with the same text.
do $do$
begin
  if to_regprocedure('private.menu_order(text)') is null then
    create function private.menu_order(p_department_code text) returns int
      language sql immutable parallel safe set search_path = public, pg_temp as $$
      select coalesce(array_position(array['social_media', 'performance_ads', 'seo', 'influencer', 'studio', 'ai', 'tech'], p_department_code), 100);
    $$;
    comment on function private.menu_order(text) is
      'P5 round 4: the place of a department in the menu (web/src/lib/units.ts has the same list); the others come after, by name.';
    revoke all on function private.menu_order(text) from public, anon;
    grant execute on function private.menu_order(text) to authenticated, service_role;
  end if;
end $do$;

-- ---- Fees of a day ----------------------------------------------------------------------------------------------------
-- private.home_top_fees for any day; that one now asks this one about today. A contract that is paused now ran until the day
-- it was paused; a pause that is over is not written down anywhere, nor is a fee from before a change.
create function private.home_fees_on(p_day date)
  returns table (contract_id uuid, brand_id uuid, record_type text, id uuid, unit_id uuid, start_on date, monthly_fee bigint, missing boolean, account_manager_id uuid)
  language sql stable security definer set search_path = public, pg_temp as $$
  with c as materialized (
    select k.*, b.account_manager_id as manager from public.contracts k join public.brands b on b.id = k.brand_id and b.kind = 'client'
    where (select public.is_top())
      and private.contract_ran(case when k.status = 'paused' and k.paused_on > p_day then 'active' else k.status end, k.start_on, k.end_on, k.paused_on, p_day)
  ), l as materialized (
    select x.contract_id, x.id, s.unit_id, x.start_on, x.monthly_fee, x.one_time_fee
    from public.contract_services x join c on c.id = x.contract_id join public.services s on s.id = x.service_id
    where coalesce(x.start_on <= p_day, true) and coalesce(x.end_on >= p_day, true)
  )
  select c.id, c.brand_id, 'contract_service', l.id, l.unit_id, coalesce(l.start_on, c.start_on), l.monthly_fee,
         num_nonnulls(l.monthly_fee, l.one_time_fee, c.monthly_fee, c.one_time_fee) = 0, c.manager
  from l join c on c.id = l.contract_id
  union all
  select c.id, c.brand_id, 'contract', c.id, a.unit_id, c.start_on, case when c.monthly_fee > a.sum then c.monthly_fee - a.sum end,
         num_nonnulls(c.monthly_fee, c.one_time_fee) = 0, c.manager
  from c cross join lateral (select count(*) as lines, coalesce(sum(l.monthly_fee), 0)::bigint as sum,
                                    case when count(distinct l.unit_id) = 1 then min(l.unit_id::text)::uuid end as unit_id
                             from l where l.contract_id = c.id) a
  where c.monthly_fee > a.sum or a.lines = 0;
$$;
comment on function private.home_fees_on(date) is
  'P5 L3 (docs/02 F4): the monthly fees of the client contracts that ran on a day, by line, and the part of a contract''s fee that no line has; each contract adds up to the higher of its fee and its lines. For the Founder and the Business Head only (docs/04 §6).';
create or replace function private.home_top_fees()
  returns table (record_type text, id uuid, unit_id uuid, start_on date, monthly_fee bigint, missing boolean, account_manager_id uuid)
  language sql stable security definer set search_path = public, pg_temp as $$
  select f.record_type, f.id, f.unit_id, f.start_on, f.monthly_fee, f.missing, f.account_manager_id
  from private.home_fees_on((select work.local_date(now()))) f;
$$;

-- Monthly fees by branch: each month as it stood on its last day, this month as it stands today (the unit cards). One row
-- per month and branch; 'other' (fees not split by branch) only when some month has any.
--   amount        null when no running line has a fee: never 0
--   fees          how many contract lines (and rests of contracts) ran; missing: how many of them have no fee at all
--   known         false for a month before the first contract of a client: "No data"
--   before_panel  the month ended before the panel was opened: contracts that had ended by then may never have been loaded
create function public.home_fee_months(p_months int default 6)
  returns table (month date, as_of date, unit_code text, unit_name text, amount bigint, fees int, missing int, known boolean, before_panel boolean)
  language sql stable security invoker set search_path = public, pg_temp as $$
  with t as materialized (select work.local_date(now()) as day, work.panel_opened_on() as opened),
  m as materialized (
    select x.month, least((x.month + interval '1 month')::date - 1, t.day) as as_of
    from t cross join generate_series(0, least(greatest(coalesce(p_months, 6), 1), 24) - 1) g
    cross join lateral (select (date_trunc('month', t.day::timestamp) - g * interval '1 month')::date as month) x
    where (select public.is_top())
  ), first as materialized (
    select min(c.start_on) as day from public.contracts c join public.brands b on b.id = c.brand_id and b.kind = 'client'
    where c.status in ('active', 'paused', 'ended')
  ), f as materialized (
    select m.month, case when u.code in ('agency', 'studio', 'ai_studio', 'tech') then u.code else 'other' end as code, x.monthly_fee, x.missing
    from m cross join lateral private.home_fees_on(m.as_of) x left join public.business_units u on u.id = x.unit_id
  ), who as (
    select u.code, u.name, u.sort from public.business_units u where u.code in ('agency', 'studio', 'ai_studio', 'tech')
    union all
    select 'other', null, 1000 where exists (select 1 from f where f.code = 'other')
  )
  select m.month, m.as_of, w.code, w.name, a.amount, a.n, a.missing, coalesce(first.day <= m.as_of, false), coalesce(m.as_of < t.opened, false)
  from t cross join m cross join first cross join who w
  cross join lateral (select sum(f.monthly_fee)::bigint as amount, count(*)::int as n, (count(*) filter (where f.missing))::int as missing
                      from f where f.month = m.month and f.code = w.code) a
  order by m.month, w.sort;
$$;
comment on function public.home_fee_months(int) is
  'P5 L3 (home, "Monthly fees by branch, last six months"): what client contracts paid a month, by branch, on the last day of each month and today, in paise, by the rule of the unit cards. For the Founder and the Business Head; nothing for anybody else.';

-- ---- What a brand takes, and what to pitch next -----------------------------------------------------------------------
create function private.home_brand_services() returns table (brand_id uuid, unit_code text, department_code text, service_code text)
  language sql stable security definer set search_path = public, pg_temp as $$
  with t as materialized (select work.local_date(now()) as day)
  select distinct c.brand_id, u.code, d.code, s.code
  from t cross join public.contracts c join public.brands b on b.id = c.brand_id and b.kind = 'client'
  join public.contract_services l on l.contract_id = c.id
  join public.services s on s.id = l.service_id join public.business_units u on u.id = s.unit_id left join public.departments d on d.id = s.department_id
  where c.status = 'active' and c.start_on <= t.day and coalesce(c.end_on >= t.day, true)
    and coalesce(l.start_on <= t.day, true) and coalesce(l.end_on >= t.day, true) and c.brand_id in (select private.home_brands());
$$;
comment on function private.home_brand_services() is
  'P5 L3: the services that run today for each client brand the caller can open, by the rule of private.home_brand_units, which counts their branches. No fees.';
create or replace function private.home_brand_units() returns table (brand_id uuid, unit_code text)
  language sql stable security definer set search_path = public, pg_temp as $$
  select distinct s.brand_id, s.unit_code from private.home_brand_services() s;
$$;

-- The rules of the prototype, in its order: '<branch>:<idea>'. The words of an idea are the page's (components/home/data.ts).
create function private.pitch_ideas(p_units text[], p_departments text[], p_services text[], p_monthly_fee bigint) returns text[]
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce(array_agg(x.idea order by x.pos), '{}')
  from (values
    (1, 'studio:social_content', not 'studio' = any (p_units) and 'social_media' = any (p_departments)),
    (2, 'studio:ad_creatives', not 'studio' = any (p_units) and 'performance_ads' = any (p_departments)),
    -- They take the Studio, but nothing of it that makes ads.
    (3, 'studio:campaign_creatives', 'studio' = any (p_units) and 'performance_ads' = any (p_departments) and not p_services && '{creative_design,creator_production}'),
    (4, 'ai_studio:chatbot_or_landing_page', not 'ai_studio' = any (p_units)),
    (5, 'tech:crm', not 'tech' = any (p_units) and coalesce(p_monthly_fee, 0) >= 10000000),  -- Rs 1,00,000 a month
    (6, 'agency:seo', not 'seo' = any (p_departments))) x(pos, idea, holds)
  where x.holds;
$$;
comment on function private.pitch_ideas(text[], text[], text[], bigint) is
  'P5 L3: what to offer a client brand next, from the branches, departments and services that work for it and its monthly fee in paise. Rules of prototype/index.html, crossSell.';

-- {total, rows: [{brand_id, slug, name, monthly_fee, fee_missing, takes, missing, ideas}]}: the highest fee first.
create function public.home_cross_sell(p_rows int default 6) returns jsonb
  language sql stable security invoker set search_path = public, pg_temp as $$
  with has as materialized (
    select s.brand_id, array_agg(distinct s.unit_code) as units, array_agg(distinct s.department_code) filter (where s.department_code is not null) as departments,
           array_agg(distinct s.service_code) as services
    from private.home_brand_services() s where (select public.is_top()) group by s.brand_id
  ), fee as materialized (
    select f.brand_id, sum(f.monthly_fee)::bigint as amount, bool_or(f.missing) as missing
    from private.home_fees_on((select work.local_date(now()))) f group by f.brand_id
  ), unit as materialized (
    select u.code, u.sort from public.business_units u where u.code in ('agency', 'studio', 'ai_studio', 'tech')
  ), brand as materialized (
    select b.id, b.slug, b.name, f.amount, coalesce(f.missing, true) as fee_missing, x.takes, x.lacks,
           private.pitch_ideas(coalesce(h.units, '{}'), coalesce(h.departments, '{}'), coalesce(h.services, '{}'), f.amount) as ideas,
           row_number() over (order by f.amount desc nulls last, b.name, b.id) as pos
    from public.brands b left join has h on h.brand_id = b.id left join fee f on f.brand_id = b.id
    cross join lateral (select coalesce(array_agg(u.code order by u.sort) filter (where u.code = any (h.units)), '{}') as takes,
                               array_agg(u.code order by u.sort) filter (where (u.code = any (h.units)) is not true) as lacks from unit u) x
    where (select public.is_top()) and b.kind = 'client' and b.status in ('active', 'notice') and x.lacks is not null
  )
  select case when (select public.is_top()) then jsonb_build_object('total', (select count(*) from brand), 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('brand_id', b.id, 'slug', b.slug, 'name', b.name, 'monthly_fee', b.amount, 'fee_missing', b.fee_missing,
                                        'takes', b.takes, 'missing', b.lacks, 'ideas', b.ideas[1:2]) order by b.pos)
    from brand b where b.pos <= least(greatest(coalesce(p_rows, 6), 0), 100)), '[]')) end;
$$;
comment on function public.home_cross_sell(int) is
  'P5 L3 (home, "Pitch next"): active client brands no branch of the four works for, with their monthly fee and up to two ideas. Null for everybody but the Founder and the Business Head.';

-- ---- Alerts, work, meetings, decisions --------------------------------------------------------------------------------
-- {total, keys: {<severity>: n}, rows: [{id, severity, state, rule_code, title, detail, path, at, owner_id, owner}]}
-- The alerts of the number scope-alerts, read once: the policy of alerts is what takes the time here.
create function public.home_alerts(p_rows int default 8) returns jsonb
  language sql stable security invoker set search_path = public, pg_temp as $$
  with mine as materialized (
    select a.id, a.severity, a.state, a.rule_code, a.title, a.detail, a.link_path, a.link_query, a.first_seen_at, a.owner_id
    from public.alerts a where a.id = any (array(select private.home_open_alerts())) and a.state in ('open', 'acknowledged', 'snoozed')
  ), page as materialized (
    select m.*, row_number() over (order by m.severity, m.first_seen_at, m.id) as pos from mine m order by pos limit least(greatest(coalesce(p_rows, 8), 0), 50)
  )
  select case when public.current_person_id() is not null then jsonb_build_object('total', (select count(*) from mine),
    'keys', (select coalesce(jsonb_object_agg(k.severity, k.n), '{}') from (select m.severity, count(*) as n from mine m group by m.severity) k),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'severity', x.severity, 'state', x.state, 'rule_code', x.rule_code, 'title', x.title, 'detail', x.detail,
                      'path', x.link_path || coalesce(case when x.link_path like '%?%' then '&' else '?' end || nullif(ltrim(x.link_query, '?'), ''), ''),
                      'at', x.first_seen_at, 'owner_id', x.owner_id, 'owner', coalesce(p.display_name, p.full_name)) order by x.pos), '[]')
             from page x left join public.people p on p.id = x.owner_id)) end;
$$;
comment on function public.home_alerts(int) is
  'P5 L3 (home, "Alerts"): the open alerts the caller can read in their scope, not only their own, the critical first and then what waits longest; how many there are of each severity.';

-- Heads, the Team Lead and the two: what is blocked, overdue or waits for my review, each task once ("attention"). Everybody
-- else: my open tasks ("mine"). Soonest due first.
-- {mode, total, blocked, overdue, review, rows: [{id, key, title, status, priority, due_at, overdue, blocked, review,
--  assignee_id, assignee, department, brand, brand_slug}]}
create function public.home_work(p_rows int default 6) returns jsonb
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  me uuid := public.current_person_id();
  v_heads boolean := coalesce(public.my_role() in ('founder', 'business_head', 'digital_marketing_head', 'operations_head', 'team_lead'), false);
  v_review uuid[];
begin
  if me is null then
    return null;
  end if;
  if v_heads then
    v_review := array(select r.id from private.home_task_reviews() r);
  end if;
  return (
    with mine as materialized (
      select t.id, t.due_at, t.key, t.status from private.home_scope_tasks() t where v_heads and (t.status = 'blocked' or t.due_at < now())
      union
      select t.id, t.due_at, t.key, t.status from public.tasks t where v_heads and t.id = any (v_review)
      union
      select t.id, t.due_at, t.key, t.status from public.tasks t where not v_heads and t.assignee_id = me and t.status not in ('approved', 'closed', 'cancelled')
    ), w as materialized (
      select m.id, m.due_at, m.key, m.status = 'blocked' as blocked, m.due_at < now() as overdue, coalesce(m.id = any (v_review), false) as review from mine m
    ), page as materialized (
      select w.*, row_number() over (order by w.due_at nulls last, w.key) as pos from w
      order by pos limit least(greatest(coalesce(p_rows, 6), 0), 50)
    )
    select jsonb_build_object('mode', case when v_heads then 'attention' else 'mine' end, 'total', count(*), 'blocked', count(*) filter (where w.blocked),
      'overdue', count(*) filter (where w.overdue), 'review', case when v_heads then count(*) filter (where w.review) end,
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'key', t.key, 'title', t.title, 'status', t.status, 'priority', t.priority, 'due_at', t.due_at,
                        'overdue', coalesce(x.overdue, false), 'blocked', x.blocked, 'review', x.review, 'assignee_id', t.assignee_id,
                        'assignee', coalesce(p.display_name, p.full_name), 'department', d.name, 'brand', b.name, 'brand_slug', b.slug) order by x.pos), '[]')
               from page x join public.tasks t on t.id = x.id left join public.people p on p.id = t.assignee_id
               left join public.departments d on d.id = t.department_id left join public.brands b on b.id = t.brand_id))
    from w);
end $$;
comment on function public.home_work(int) is
  'P5 L3 (home, "Needs attention first" or "My work, soonest first"): blocked, overdue and to review in the caller''s scope for who leads work, else the caller''s own open tasks, by due time; and how many of each.';

-- {total, rows: [{id, title, kind, starts_at, ends_at, organizer_id, organizer, people, location, meet_url, path}]}
-- people: invited and not declined, the organiser included, guests from outside too.
create function public.home_meetings(p_rows int default 6) returns jsonb
  language sql stable security invoker set search_path = public, pg_temp as $$
  with mine as materialized (select f.record_id as id, f.at from private.home_facts('my-meetings') f),
  page as materialized (select m.*, row_number() over (order by m.at, m.id) as pos from mine m order by pos limit least(greatest(coalesce(p_rows, 6), 0), 50))
  select case when public.current_person_id() is not null then jsonb_build_object('total', (select count(*) from mine), 'rows', (
    select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'title', m.title, 'kind', m.kind, 'starts_at', m.starts_at, 'ends_at', m.ends_at,
             'organizer_id', m.organizer_id, 'organizer', coalesce(o.display_name, o.full_name), 'location', m.location, 'meet_url', m.meet_url, 'path', '/calendar/' || m.id,
             'people', (select count(*) + case when m.organizer_id is not null and not coalesce(bool_or(x.person_id = m.organizer_id), false) then 1 else 0 end
                        from public.meeting_participants x where x.meeting_id = m.id and x.removed_at is null and x.response is distinct from 'declined')) order by x.pos), '[]')
    from page x join public.meetings m on m.id = x.id left join public.people o on o.id = m.organizer_id)) end;
$$;
comment on function public.home_meetings(int) is
  'P5 L3 (home, "Coming up"): the caller''s next meetings of the coming 7 days (the number My meetings), with kind, time and how many people.';

-- {total, late, rows: [{id, title, context, impact, required_by, late, owner_id, raised_by, decider_id, decider, brand, brand_slug, can_decide, path}]}
create function public.home_decisions(p_rows int default 4) returns jsonb
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_today date := work.local_date(now());
begin
  if not coalesce(public.my_role()::text = any (array(select unnest(t.roles) from private.home_tiles() t where t.tile = 'decisions-open')), false) then
    return null;
  end if;
  return (
    with page as materialized (
      select d.*, row_number() over (order by d.required_by nulls last, d.created_at, d.id) as pos from public.decisions d where d.status = 'open'
      order by pos limit least(greatest(coalesce(p_rows, 4), 0), 50)
    )
    select jsonb_build_object('total', count(*), 'late', count(*) filter (where d.required_by < v_today),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'context', x.context, 'impact', x.impact_if_delayed, 'required_by', x.required_by,
                        'late', coalesce(x.required_by < v_today, false), 'owner_id', x.owner_id, 'raised_by', coalesce(o.display_name, o.full_name),
                        'decider_id', x.decider_id, 'decider', coalesce(c.display_name, c.full_name), 'brand', b.name, 'brand_slug', b.slug,
                        'can_decide', public.is_top() and public.can_raise_decision(x.owner_id, x.brand_id), 'path', '/decisions/' || x.id) order by x.pos), '[]')
               from page x left join public.people o on o.id = x.owner_id left join public.people c on c.id = x.decider_id left join public.brands b on b.id = x.brand_id))
    from public.decisions d where d.status = 'open');
end $$;
comment on function public.home_decisions(int) is
  'P5 L3 (home, "Decisions required" or "Decisions you raised"): the open decisions the caller can read, the soonest first. Null for a role that neither raises nor decides any.';

-- ---- One card per brand ------------------------------------------------------------------------------------------------
-- {total, rows: [{id, slug, name, kind, status, health, health_at, category, account_manager_id, account_manager, units,
--   links: [{id, kind, label, url}],
--   ads:     null, or {accounts, other_currency, spend_today, spend_at, not_read, cap, no_cap,
--                      sales: null, or [{platform, accounts, counted, spend, revenue, roas}], leads: null, or [{platform, accounts, counted, spend, leads, cost}]},
--   content: null, or {planned, published}}]}
-- The worst health first. No fees. ads and content are null when the caller does not read them for this brand; ads also when
-- the brand has no ad account. Only the spend of Meta and Google is added up; an account in another currency is only counted.
create function public.home_brands_cards(p_rows int default null, p_brand_ids uuid[] default null) returns jsonb
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_zone text := work.time_zone();
  v_month date := date_trunc('month', work.local_date(now())::timestamp)::date;
  v_rows int := least(greatest(coalesce(p_rows, case when public.my_role() in ('employee', 'account_manager') then 12 else 6 end), 0), 200);
  -- As the policy of content_items has it for a whole brand: who reads only a post of their own gets no count of the brand.
  v_content boolean := private.sees_all_brand_work('social_media');
  v_brands uuid[] := array(select private.reach_delivery_brands());
begin
  if public.current_person_id() is null then
    return null;
  end if;
  return (
    with b as materialized (
      select x.*, case when x.health_updated_at >= now() - interval '8 days' then x.health end as call
      from public.brands x where x.status <> 'churned' and (p_brand_ids is null or x.id = any (p_brand_ids))
    ), page as materialized (
      select b.*, row_number() over (order by case b.call when 'red' then 1 when 'amber' then 2 when 'green' then 4 else 3 end, b.name, b.id) as pos
      from b order by pos limit v_rows
    ), unit as materialized (
      select n.brand_id, array_agg(n.unit_code order by u.sort) as codes
      from private.home_brand_units() n join public.business_units u on u.code = n.unit_code and u.code in ('agency', 'studio', 'ai_studio', 'tech') group by n.brand_id
    ), account as materialized (
      select a.id, a.brand_id, a.platform, a.daily_cap, coalesce(a.currency = 'INR', false) as inr, s.spend_at,
             coalesce(a.objective, 'sales') = 'sales' as sales, coalesce(a.objective, 'leads') = 'leads' as leads,
             case when a.connection_status = 'connected' and s.fresh then s.spend_today end as today
      from public.ad_accounts a join public.ads_accounts() s on s.ad_account_id = a.id
      where a.archived_at is null and a.brand_id in (select page.id from page)
    ), week as materialized (
      select w.ad_account_id, w.spend, w.revenue, w.leads from public.ads_totals() w where w.period = 'last_7' and w.complete and exists (select 1 from account)
    ), ratio as materialized (   -- each platform by itself: they count sales and leads differently (docs/02 F12)
      select a.brand_id, a.platform,
             case when bool_or(a.sales) then jsonb_build_object('platform', a.platform, 'accounts', count(*) filter (where a.sales),
                    'counted', count(*) filter (where a.sales and w.spend is not null and w.revenue is not null),
                    'spend', sum(w.spend) filter (where a.sales and w.revenue is not null), 'revenue', sum(w.revenue) filter (where a.sales and w.spend is not null),
                    'roas', trunc(sum(w.revenue) filter (where a.sales and w.spend is not null) / nullif(sum(w.spend) filter (where a.sales and w.revenue is not null), 0), 2)) end as sales,
             case when bool_or(a.leads) then jsonb_build_object('platform', a.platform, 'accounts', count(*) filter (where a.leads),
                    'counted', count(*) filter (where a.leads and w.spend is not null and w.leads is not null),
                    'spend', sum(w.spend) filter (where a.leads and w.leads is not null), 'leads', sum(w.leads) filter (where a.leads and w.spend is not null),
                    'cost', round(sum(w.spend) filter (where a.leads and w.leads is not null) / nullif(sum(w.leads) filter (where a.leads and w.spend is not null), 0))) end as leads
      from account a left join week w on w.ad_account_id = a.id where a.inr group by a.brand_id, a.platform
    ), ads as materialized (
      select a.brand_id, jsonb_build_object('accounts', count(*) filter (where a.inr), 'other_currency', count(*) filter (where not a.inr),
               'spend_today', sum(a.today) filter (where a.inr), 'spend_at', min(a.spend_at) filter (where a.inr and a.today is not null),
               'not_read', count(*) filter (where a.inr and a.today is null),
               'cap', case when count(a.daily_cap) filter (where a.inr) = count(*) filter (where a.inr) then sum(a.daily_cap) filter (where a.inr) end,
               'no_cap', count(*) filter (where a.inr and a.daily_cap is null),
               'sales', (select jsonb_agg(r.sales order by r.platform) from ratio r where r.brand_id = a.brand_id and r.sales is not null),
               'leads', (select jsonb_agg(r.leads order by r.platform) from ratio r where r.brand_id = a.brand_id and r.leads is not null)) as facts
      from account a group by a.brand_id
    ), content as materialized (
      select c.brand_id, count(*) as planned, count(*) filter (where c.status = 'published') as published
      from public.content_items c
      where c.brand_id in (select page.id from page) and c.status <> 'cancelled'
        and c.planned_publish_at >= v_month::timestamp at time zone v_zone and c.planned_publish_at < (v_month + interval '1 month') at time zone v_zone
      group by c.brand_id
    )
    select jsonb_build_object('total', (select count(*) from b), 'rows', coalesce(jsonb_agg(jsonb_build_object(
             'id', x.id, 'slug', x.slug, 'name', x.name, 'kind', x.kind, 'status', x.status, 'health', x.call, 'health_at', x.health_updated_at,
             'category', coalesce(s.name, x.industry), 'account_manager_id', x.account_manager_id, 'account_manager', coalesce(m.display_name, m.full_name),
             'units', coalesce(to_jsonb(u.codes), '[]'),
             'links', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'label', l.label, 'url', l.url) order by l.kind, l.label, l.id), '[]')
                       from public.brand_links l where l.brand_id = x.id and l.archived_at is null),
             'ads', a.facts,
             'content', case when v_content or x.id = any (v_brands) then jsonb_build_object('planned', coalesce(c.planned, 0), 'published', coalesce(c.published, 0)) end) order by x.pos), '[]'))
    from page x left join public.sectors s on s.id = x.sector_id left join public.people m on m.id = x.account_manager_id
    left join unit u on u.brand_id = x.id left join ads a on a.brand_id = x.id left join content c on c.brand_id = x.id);
end $$;
comment on function public.home_brands_cards(int, uuid[]) is
  'P5 L3 (home and /brands, the brand card): the brands the caller can open that have not left, with health, branches, links, ads today and of the last 7 whole days, and this month''s posts, each part only as far as the caller reads it. No fees.';

-- ---- Departments --------------------------------------------------------------------------------------------------------
create function private.home_departments() returns setof uuid
  language sql stable security invoker set search_path = public, pg_temp as $$
  select d.id from public.departments d join public.business_units u on u.id = d.unit_id
  where coalesce(d.active, true) and u.code <> 'management'
    and ((select public.is_top())
         or ((select public.my_role()) in ('digital_marketing_head', 'operations_head', 'team_lead') and d.id in (select private.reach_work_departments())));
$$;
comment on function private.home_departments() is
  'P5 L3: the departments on /departments: all but Management for the Founder and the Business Head, their own for the two heads and the Team Lead, none for anybody else.';

-- Today's update of a person, and the day of their last one:
--   submitted, late, due (not yet), missing, off, leave, not_due   as on the updates board
--   not_asked   no daily update is asked of them     not_shown   the caller does not read their updates
create function private.home_updates(p_people uuid[]) returns table (person_id uuid, state text, last_on date)
  language sql stable security invoker set search_path = public, pg_temp as $$
  with t as materialized (select work.local_date(now()) as day),
  who as materialized (select p.id, p.daily_update_required as asked, public.can_see_person_work(p.id) as reads from public.people p where p.id = any (p_people)),
  board as materialized (select b.person_id, b.status from t cross join lateral public.daily_update_board(t.day, t.day) b where b.person_id = any (p_people))
  select w.id, case when not w.reads then 'not_shown' when not coalesce(w.asked, false) then 'not_asked' else coalesce(b.status, 'not_due') end,
         case when w.reads then (select max(u.work_date) from public.daily_updates u where u.person_id = w.id and u.submitted_at is not null) end
  from who w left join board b on b.person_id = w.id;
$$;
comment on function private.home_updates(uuid[]) is
  'P5 L3: how today''s daily update of some people stands and the day of their last one, for whoever reads their updates (docs/04 §3); else "not_shown".';

-- health, by the prototype's rule: overdue and blocked together 3 or more red, 1 or 2 amber, none green. A task that is both
-- counts twice, as there. It raises no alert (G-16) and is no health call of a person.
create function public.departments_overview()
  returns table (id uuid, code text, name text, unit_code text, unit_name text, lead_id uuid, lead_name text, people int,
                 open int, overdue int, blocked int, update_state text, last_update date, health text)
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_ids uuid[] := array(select private.home_departments());
begin
  return query
  with d as materialized (
    select x.id, x.code, x.name, x.lead_person_id, u.code as unit_code, u.name as unit_name, u.sort
    from public.departments x join public.business_units u on u.id = x.unit_id where x.id = any (v_ids)
  ), work as materialized (
    select t.department_id, count(*)::int as open, (count(*) filter (where t.due_at < now()))::int as overdue, (count(*) filter (where t.status = 'blocked'))::int as blocked
    from public.tasks t where t.department_id = any (v_ids) and t.status not in ('approved', 'closed', 'cancelled') group by t.department_id
  ), said as materialized (
    select s.* from private.home_updates(array(select d.lead_person_id from d where d.lead_person_id is not null)) s
  )
  select d.id, d.code, d.name, d.unit_code, d.unit_name, l.id, coalesce(l.display_name, l.full_name),
         (select count(*)::int from public.people p where p.department_id = d.id and p.employment_status <> 'exited'),
         coalesce(w.open, 0), coalesce(w.overdue, 0), coalesce(w.blocked, 0), s.state, s.last_on,
         case when coalesce(w.overdue + w.blocked, 0) >= 3 then 'red' when coalesce(w.overdue + w.blocked, 0) >= 1 then 'amber' else 'green' end
  from d left join work w on w.department_id = d.id left join public.people l on l.id = d.lead_person_id and l.employment_status <> 'exited'
  left join said s on s.person_id = l.id
  order by d.sort, private.menu_order(d.code), d.name;
end $$;
comment on function public.departments_overview() is
  'P5 L3 (home "Department gaps", and /departments): each department of the caller''s scope with its lead, open, overdue and blocked tasks, the lead''s daily update and the health of the prototype''s rule.';

-- reads_work: the caller reads this person's updates and all their tasks. Without it (somebody of another line) open,
-- overdue and blocked are the tasks the caller can open.
create function public.department_team(p_department_id uuid)
  returns table (person_id uuid, name text, role public.app_role, designation text, is_lead boolean, brands int,
                 open int, overdue int, blocked int, update_state text, last_update date, reads_work boolean)
  language plpgsql stable security invoker set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_people uuid[];
  v_today date := work.local_date(now());
begin
  if p_department_id is null or not exists (select 1 from private.home_departments() d(id) where d.id = p_department_id) then
    return;
  end if;
  v_people := array(select p.id from public.people p where p.department_id = p_department_id and p.employment_status <> 'exited');
  return query
  with work as materialized (
    select t.assignee_id, count(*)::int as open, (count(*) filter (where t.due_at < now()))::int as overdue, (count(*) filter (where t.status = 'blocked'))::int as blocked
    from public.tasks t where t.assignee_id = any (v_people) and t.status not in ('approved', 'closed', 'cancelled') group by t.assignee_id
  ), brand as materialized (
    -- On the brand's team today, or its Account Manager.
    select x.person_id, count(distinct x.brand_id)::int as n
    from (select m.person_id, m.brand_id from public.brand_members m where m.person_id = any (v_people) and coalesce(m.to_date >= v_today, true)
          union all select b.account_manager_id, b.id from public.brands b where b.account_manager_id = any (v_people)) x
    join public.brands b on b.id = x.brand_id and b.status <> 'churned' group by x.person_id
  )
  select p.id, coalesce(p.display_name, p.full_name), p.role, p.designation, coalesce(p.id = d.lead_person_id, false), coalesce(b.n, 0),
         coalesce(w.open, 0), coalesce(w.overdue, 0), coalesce(w.blocked, 0), s.state, s.last_on, s.state <> 'not_shown'
  from public.people p join public.departments d on d.id = p.department_id left join work w on w.assignee_id = p.id left join brand b on b.person_id = p.id
  left join private.home_updates(v_people) s on s.person_id = p.id
  where p.id = any (v_people)
  order by coalesce(p.id = d.lead_person_id, false) desc, coalesce(p.display_name, p.full_name), p.id;
end $$;
comment on function public.department_team(uuid) is
  'P5 L3 (/departments): the people of a department of the caller''s scope with brands, open, overdue and blocked tasks and their daily update. Nothing for a department outside it.';

revoke all on function private.home_fees_on(date), private.home_top_fees(), private.home_brand_services(), private.home_brand_units(), private.pitch_ideas(text[], text[], text[], bigint),
  private.home_departments(), private.home_updates(uuid[]), public.home_fee_months(int), public.home_cross_sell(int), public.home_alerts(int), public.home_work(int),
  public.home_meetings(int), public.home_decisions(int), public.home_brands_cards(int, uuid[]), public.departments_overview(), public.department_team(uuid)
  from public, anon, service_role;
grant execute on function private.home_fees_on(date), private.home_top_fees(), private.home_brand_services(), private.home_brand_units(), private.pitch_ideas(text[], text[], text[], bigint),
  private.home_departments(), private.home_updates(uuid[]), public.home_fee_months(int), public.home_cross_sell(int), public.home_alerts(int), public.home_work(int),
  public.home_meetings(int), public.home_decisions(int), public.home_brands_cards(int, uuid[]), public.departments_overview(), public.department_team(uuid)
  to authenticated;

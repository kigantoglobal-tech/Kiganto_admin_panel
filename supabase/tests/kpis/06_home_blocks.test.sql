-- P5 L3: the blocks of the prototype's homes and /departments (20261228030000_50_home_figures, 20261228031000_50_home_blocks).
--   1  fees month by month: by branch, a pause, an end, a rest without a branch; what is not known; only the two
--   2  pitch next: the rules as a pure function, and the list; only the two
--   3  brand cards: every role gets the brands, accounts and posts it may read, ratios are sums over sums, no fee anywhere
--   4  departments and teams: whose, the counts, the lead's update, the health rule
--   5  alerts, work, meetings, decisions: scope, order, counts
--   6  my-review is the rule of can_write_task for every role
-- Fictional fixtures, written with triggers off and rolled back.
begin;
select plan(45);

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create temp table users (n int primary key, who text not null, role text not null, id uuid not null) on commit drop;
insert into users select n, who, p.role::text, p.id
from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin}'::text[]) with ordinality u(who, n)
join public.people p on p.id = ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid;
create function pg_temp.u(p text) returns uuid language sql stable as $$ select id from pg_temp.users where who = p $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.unit(c text) returns uuid language sql stable as $$ select id from public.business_units where code = c $$;
create function pg_temp.svc(c text) returns uuid language sql stable as $$ select id from public.services where code = c $$;
create function pg_temp.x(n int) returns uuid language sql immutable as $$ select ('42000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.d(days int) returns date language sql stable as $$ select work.local_date(now()) + days $$;
-- The first day of a month, counted from this one.
create function pg_temp.m(k int) returns date language sql stable as $$ select (date_trunc('month', work.local_date(now())::timestamp) + k * interval '1 month')::date $$;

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
-- The same as the owner, who has no policy, but as if the person called: what the rules written as functions say.
create function pg_temp.owner_val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute q into res;
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.values_of(q text) returns text language sql as $$
  select string_agg(coalesce(pg_temp.val(u.id, q), '-'), ' ' order by u.n) from pg_temp.users u $$;

-- =====================================================================================================
-- Fixtures
-- =====================================================================================================
set local session_replication_role = replica;
update public.brands set status = 'churned';   -- the seed's: only the ones here count
update public.people set working_days = '{1,2,3,4,5,6,7}', first_sign_in_at = '2020-01-01', created_at = '2020-01-01', joined_on = '2020-01-01', daily_update_required = true, employment_status = 'active';
update public.holidays set removed_at = now() where removed_at is null and day = pg_temp.d(0);
update public.settings set value = to_jsonb(pg_temp.m(-2)::text) where key = 'panel_opened_on';
update public.departments set lead_person_id = null;
update public.departments set lead_person_id = pg_temp.u('tl') where code = 'social_media';

insert into public.brands (id, slug, name, kind, status, account_manager_id, industry, health, health_reason, health_updated_at)
select pg_temp.x(n), 'l3-' || n, 'L3 ' || name, kind::public.brand_kind, st::public.brand_status, pg_temp.u(am), 'Food', h::public.health, case when h <> 'green' then 'Fixture' end, now() - age
from (values (1, 'Alpha', 'client', 'active', 'am', 'green', interval '1 day'), (2, 'Beta', 'client', 'active', 'am', 'red', interval '1 day'),
             (3, 'Gamma', 'client', 'notice', 'bh', 'green', interval '9 days'), (4, 'Delta', 'client', 'active', 'bh', null, null),
             (5, 'Epsilon', 'client', 'active', 'bh', 'amber', interval '2 days'), (6, 'Zeta', 'client', 'churned', 'am', 'green', interval '1 day'),
             (7, 'Our own', 'internal', 'active', 'bh', null, null)) v(n, name, kind, st, am, h, age);
insert into public.brand_members (id, brand_id, person_id, role_on_brand, from_date, to_date)
values (pg_temp.x(11), pg_temp.x(1), pg_temp.u('emp'), 'executor', pg_temp.d(-9), null), (pg_temp.x(12), pg_temp.x(2), pg_temp.u('emp'), 'executor', pg_temp.d(-9), pg_temp.d(-1)),
       (pg_temp.x(13), pg_temp.x(7), pg_temp.u('emp'), 'executor', pg_temp.d(-9), pg_temp.d(0));

-- 1: two lines, two branches. 2: ended with the month before last. 3: paused last month. 4: a fee above its lines, since last
-- month. 5: since this month, no fee written down. 6: a draft.
insert into public.contracts (id, brand_id, number, pricing_model, status, start_on, end_on, paused_on, monthly_fee)
values (pg_temp.x(101), pg_temp.x(1), 'L3-1', 'retainer', 'active', pg_temp.m(-4) + 9, null, null, null),
       (pg_temp.x(102), pg_temp.x(2), 'L3-2', 'retainer', 'ended', pg_temp.m(-3), pg_temp.m(-1) - 1, null, 7000001),
       (pg_temp.x(103), pg_temp.x(3), 'L3-3', 'retainer', 'paused', pg_temp.m(-2) + 14, null, pg_temp.m(-1) + 5, 4000000),
       (pg_temp.x(104), pg_temp.x(4), 'L3-4', 'retainer', 'active', pg_temp.m(-1), null, null, 9000000),
       (pg_temp.x(105), pg_temp.x(5), 'L3-5', 'retainer', 'active', pg_temp.m(0), null, null, null),
       (pg_temp.x(106), pg_temp.x(5), 'L3-6', 'retainer', 'draft', pg_temp.m(-9), null, null, 99);
insert into public.contract_services (id, contract_id, service_id, monthly_fee)
values (pg_temp.x(111), pg_temp.x(101), pg_temp.svc('social_media'), 10000000), (pg_temp.x(112), pg_temp.x(101), pg_temp.svc('video_production'), 5000000),
       (pg_temp.x(113), pg_temp.x(102), pg_temp.svc('seo_ai_search'), 7000001), (pg_temp.x(114), pg_temp.x(103), pg_temp.svc('ai_agents'), 4000000),
       (pg_temp.x(115), pg_temp.x(104), pg_temp.svc('performance_marketing'), 3000000), (pg_temp.x(116), pg_temp.x(104), pg_temp.svc('video_production'), 2000000),
       (pg_temp.x(117), pg_temp.x(105), pg_temp.svc('web_development'), null);

insert into public.brand_links (id, brand_id, kind, label, url)
values (pg_temp.x(121), pg_temp.x(1), 'instagram', 'Main', 'https://example.test/i'), (pg_temp.x(122), pg_temp.x(1), 'google_ads', null, 'https://example.test/g'),
       (pg_temp.x(123), pg_temp.x(3), 'website', null, 'https://example.test/w');
insert into public.brand_links (id, brand_id, kind, label, url, archived_at) values (pg_temp.x(124), pg_temp.x(1), 'drive_folder', 'Taken away', 'https://example.test/d', now());
-- 1 sells: one account read whole, one never read and without a cap, one at Google, one in dollars. 2 brings leads. 4 is read, but 4 hours ago.
insert into public.ad_accounts (id, brand_id, platform, external_id, name, currency, connection_status, objective, daily_cap, last_synced_at, history_read_at)
values (pg_temp.x(131), pg_temp.x(1), 'meta', '4231', 'L3 one', 'INR', 'connected', 'sales', 2500000, now(), now()),
       (pg_temp.x(132), pg_temp.x(1), 'meta', '4232', 'L3 two', 'INR', 'connected', 'sales', null, null, null),
       (pg_temp.x(133), pg_temp.x(2), 'meta', '4233', 'L3 three', 'INR', 'connected', 'leads', 100000, now(), now()),
       (pg_temp.x(134), pg_temp.x(4), 'meta', '4234', 'L3 four', 'INR', 'connected', 'sales', 100000, now() - interval '4 hours', null),
       (pg_temp.x(135), pg_temp.x(1), 'google', '4235', 'L3 five', 'INR', 'connected', 'sales', 300000, now(), now()),
       (pg_temp.x(136), pg_temp.x(1), 'meta', '4236', 'L3 six', 'USD', 'connected', 'sales', 7, now(), now());
insert into public.ad_spend_intraday (ad_account_id, captured_at, spend_today)
select pg_temp.x(n), greatest(now() - interval '5 minutes', pg_temp.d(0)::timestamp at time zone 'Asia/Kolkata'), s from (values (131, 1800000), (133, 5000), (134, 77), (135, 100000)) v(n, s);
-- 7 whole days. The daily ratio is 1 on one day and 3.45 on the others: the average is 3.1, the sum over the sum 2.13.
insert into public.ad_metrics_daily (ad_account_id, date, spend, revenue, leads, impressions, clicks)
select pg_temp.x(131), pg_temp.d(-g), case when g = 1 then 700000 else 100000 end, case when g = 1 then 700000 else 345000 end, 0, 1, 1 from generate_series(1, 7) g
union all select pg_temp.x(133), pg_temp.d(-g), 30000, 0, 2, 1, 1 from generate_series(1, 7) g
union all select pg_temp.x(131), pg_temp.d(-8), 999999, 999999999, 0, 1, 1
union all select pg_temp.x(135), pg_temp.d(-1), 100000, 900000, 0, 1, 1;
insert into public.content_items (id, brand_id, format, title, planned_publish_at, status, owner_id)
select pg_temp.x(140 + n), pg_temp.x(b), 'post', 'L3 post ' || n, (day + time '12:00') at time zone 'Asia/Kolkata', s::public.content_status, pg_temp.u('founder')
from (values (1, 1, pg_temp.m(0), 'published'), (2, 1, pg_temp.m(1) - 1, 'idea'), (3, 1, pg_temp.m(0) + 3, 'cancelled'), (4, 1, pg_temp.m(1), 'approved'),
             (5, 1, pg_temp.m(0) - 1, 'published'), (6, 2, pg_temp.m(0) + 9, 'scheduled')) v(n, b, day, s);

update public.tasks set status = 'closed';
insert into public.tasks (id, key, title, department_id, unit_id, brand_id, assigned_by, assignee_id, reviewer_id, status, due_at, submitted_at, priority)
select pg_temp.x(200 + n), 'KG-42' || lpad(n::text, 2, '0'), 'L3 task ' || n, pg_temp.dept(d), pg_temp.unit(u), pg_temp.x(b), pg_temp.u('bh'), pg_temp.u(a), pg_temp.u(r), s::public.task_status,
       now() + due * interval '1 hour', case when s = 'submitted' then now() end, 'normal'
from (values
  (1, 'social_media', 'agency', 1, 'emp', 'tl', 'blocked', -5), (2, 'social_media', 'agency', 1, 'emp', 'tl', 'in_progress', -50),
  (3, 'social_media', 'agency', 1, 'emp', 'tl', 'submitted', 40), (4, 'social_media', 'agency', null, 'tl', 'dmh', 'in_progress', 30),
  (5, 'social_media', 'agency', 1, 'emp', 'tl', 'approved', -90), (6, 'studio', 'studio', 1, 'oh', null, 'blocked', 9),
  (7, 'studio', 'studio', null, 'oh', null, 'assigned', 90), (8, 'performance_ads', 'agency', null, 'dmh', null, 'submitted', 70),
  (9, 'social_media', 'agency', 1, 'emp', 'dmh', 'under_review', 80), (10, 'social_media', 'studio', 1, 'emp', 'tl', 'submitted', 81),
  (11, 'social_media', 'agency', 2, 'emp', 'am', 'submitted', 82), (12, 'hr', 'shared', null, 'hr', null, 'submitted', 83),
  (13, 'social_media', 'agency', 1, 'emp', 'hos', 'submitted', 84), (14, 'social_media', 'agency', 1, 'emp', null, 'submitted', 85)) v(n, d, u, b, a, r, s, due);
insert into public.daily_updates (id, person_id, work_date, submitted_at, is_late)
values (pg_temp.x(301), pg_temp.u('tl'), pg_temp.d(0), now(), false), (pg_temp.x(302), pg_temp.u('emp'), pg_temp.d(-3), now() - interval '3 days', false),
       (pg_temp.x(303), pg_temp.u('emp'), pg_temp.d(-1), null, null);   -- begun, not submitted

update public.alerts set state = 'resolved' where state in ('open', 'acknowledged', 'snoozed');
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, department_id, owner_id, severity, title, detail, link_path, state, first_seen_at)
select pg_temp.x(310 + n), 'task_overdue', 'l3:' || n, 'task', pg_temp.x(200 + t), pg_temp.dept('social_media'), pg_temp.u(o), s::public.severity, 'L3 alert ' || n, 'Why', '/tasks/KG-42' || lpad(t::text, 2, '0'),
       st::public.alert_state, now() - age * interval '1 hour'
from (values (1, 1, 'emp', 'low', 'open', 90), (2, 2, 'emp', 'critical', 'acknowledged', 1), (3, 2, 'tl', 'critical', 'open', 5), (4, 6, 'oh', 'high', 'snoozed', 2),
             (5, 2, 'emp', 'critical', 'resolved', 99)) v(n, t, o, s, st, age);
update public.meetings set status = 'cancelled';
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, status)
values (pg_temp.x(321), 'client_call', 'L3 second', now() + interval '3 days', now() + interval '73 hours', pg_temp.u('tl'), 'scheduled'),
       (pg_temp.x(322), 'internal', 'L3 first', now() - interval '1 minute', now() + interval '1 hour', pg_temp.u('dmh'), 'scheduled'),
       (pg_temp.x(323), 'internal', 'L3 not mine', now() + interval '1 day', now() + interval '25 hours', pg_temp.u('dmh'), 'scheduled');
insert into public.meeting_participants (id, meeting_id, person_id, external_email, response, removed_at)
values (pg_temp.x(331), pg_temp.x(321), pg_temp.u('emp'), null, 'accepted', null), (pg_temp.x(332), pg_temp.x(321), null, 'guest@example.test', 'needs_action', null),
       (pg_temp.x(333), pg_temp.x(321), pg_temp.u('am'), null, 'declined', null), (pg_temp.x(334), pg_temp.x(321), pg_temp.u('hr'), null, 'accepted', now()),
       (pg_temp.x(335), pg_temp.x(322), pg_temp.u('tl'), null, 'accepted', null), (pg_temp.x(336), pg_temp.x(322), pg_temp.u('dmh'), null, 'accepted', null);
update public.decisions set status = 'cancelled';
insert into public.decisions (id, title, context, impact_if_delayed, owner_id, decider_id, required_by, status, brand_id)
values (pg_temp.x(341), 'L3 late', 'Because', 'Costs a week', pg_temp.u('tl'), pg_temp.u('bh'), pg_temp.d(-1), 'open', pg_temp.x(1)),
       (pg_temp.x(342), 'L3 today', null, null, pg_temp.u('dmh'), pg_temp.u('founder'), pg_temp.d(0), 'open', null),
       (pg_temp.x(343), 'L3 made', null, null, pg_temp.u('tl'), pg_temp.u('bh'), pg_temp.d(-9), 'decided', null);

-- =====================================================================================================
-- 1. Fees month by month
-- =====================================================================================================
create function pg_temp.month(k int) returns text language sql as $$
  select pg_temp.val(pg_temp.u('founder'), format($q$select string_agg(concat_ws(' ', unit_code, coalesce(amount::text, '-'), nullif(missing, 0)), ', ' order by array_position('{agency,studio,ai_studio,tech,other}', unit_code))
    || case when bool_and(known) then '' else ' unknown' end || case when bool_and(before_panel) then ' before' else '' end from public.home_fee_months() where month = %L$q$, pg_temp.m(k))) $$;
select is(pg_temp.month(-5), 'agency -, studio -, ai_studio -, tech -, other - unknown before', 'a month before the first contract is not known, and nothing in it is 0');
select is(pg_temp.month(-4), 'agency 10000000, studio 5000000, ai_studio -, tech -, other - before', 'a contract that starts within a month counts in it, as it stands on the last day; a branch without a line has no amount');
select is(pg_temp.month(-3), 'agency 17000001, studio 5000000, ai_studio -, tech -, other - before', 'one that has ended counts in the months it ran');
select is(pg_temp.month(-2), 'agency 17000001, studio 5000000, ai_studio 4000000, tech -, other -', 'up to its last day, the last of the month; one that is paused now ran before its pause');
select is(pg_temp.month(-1), 'agency 13000000, studio 7000000, ai_studio -, tech -, other 4000000', 'from the pause on it does not count; what a contract costs above lines of two branches is not split');
select is(pg_temp.month(0), 'agency 13000000, studio 7000000, ai_studio -, tech - 1, other 4000000', 'a line without any fee is missing, not 0');
select is(pg_temp.val(pg_temp.u('founder'), $$ select string_agg(unit_code || '=' || amount, ' ' order by unit_code) from public.home_fee_months(1) where amount is not null $$),
  pg_temp.val(pg_temp.u('founder'), $$ select string_agg(k.key || '=' || (k.value ->> 'amount'), ' ' order by k.key) from jsonb_each(public.home_section('{unit-revenue}') -> 'tiles' -> 'unit-revenue' -> 'keys') k where k.value ->> 'amount' is not null $$),
  'this month is what the unit cards say');
select is(pg_temp.val(pg_temp.u('bh'), $$ select string_agg(distinct unit_name, ', ') from public.home_fee_months(1) $$),
  (select string_agg(name, ', ' order by name) from public.business_units where code in ('agency', 'studio', 'ai_studio', 'tech')), 'the names are those of the table');
select is(pg_temp.val(pg_temp.u('bh'), $$ select count(distinct month) || ' ' || (select count(distinct month) from public.home_fee_months(-3)) || ' ' || min(month) from public.home_fee_months(999) $$), '24 1 ' || pg_temp.m(-23), 'from 1 to 24 months, whatever is asked');
select is(pg_temp.values_of($$ select count(*) from public.home_fee_months() $$), '30 30' || repeat(' 0', 12), 'only the Founder and the Business Head read fees');
select is(pg_temp.values_of($$ select count(*) from private.home_fees_on(current_date) $$), '6 6' || repeat(' 0', 12), 'the helper gives them to nobody else either');

-- =====================================================================================================
-- 2. Pitch next
-- =====================================================================================================
select is((select string_agg(array_to_string(private.pitch_ideas(u, d, s, f), ' '), ' | ' order by n) from (values
    (1, '{agency}'::text[], '{social_media}'::text[], '{social_media}'::text[], null::bigint),
    (2, '{agency}', '{performance_ads,seo}', '{performance_marketing}', 9999999),
    (3, '{agency,studio}', '{performance_ads,seo,studio}', '{video_production}', 10000000),
    (4, '{agency,studio}', '{performance_ads,seo,studio}', '{creative_design}', 0),
    (5, '{agency,studio,ai_studio,tech}', '{seo}', '{}', 90000000),
    (6, '{}', '{}', '{}', null)) v(n, u, d, s, f)),
  'studio:social_content ai_studio:chatbot_or_landing_page agency:seo | studio:ad_creatives ai_studio:chatbot_or_landing_page | '
  || 'studio:campaign_creatives ai_studio:chatbot_or_landing_page tech:crm | ai_studio:chatbot_or_landing_page |  | ai_studio:chatbot_or_landing_page agency:seo',
  'the rules of the prototype, in its order; a CRM only from Rs 1,00,000 a month');
select is(pg_temp.val(pg_temp.u('founder'), $$ select (c ->> 'total') || ': ' || (select string_agg(concat_ws(' ', x ->> 'name', coalesce(x ->> 'monthly_fee', '-'), x ->> 'fee_missing', x ->> 'takes', x ->> 'missing', x ->> 'ideas'), '; ' order by o)
    from jsonb_array_elements(c -> 'rows') with ordinality r(x, o)) from (select public.home_cross_sell() c) y $$),
  '5: L3 Alpha 15000000 false ["agency", "studio"] ["ai_studio", "tech"] ["ai_studio:chatbot_or_landing_page", "tech:crm"]; '
  || 'L3 Delta 9000000 false ["agency", "studio"] ["ai_studio", "tech"] ["studio:campaign_creatives", "ai_studio:chatbot_or_landing_page"]; '
  || 'L3 Beta - true [] ["agency", "studio", "ai_studio", "tech"] ["ai_studio:chatbot_or_landing_page", "agency:seo"]; '
  || 'L3 Epsilon - true ["tech"] ["agency", "studio", "ai_studio"] ["ai_studio:chatbot_or_landing_page", "agency:seo"]; '
  || 'L3 Gamma - true [] ["agency", "studio", "ai_studio", "tech"] ["ai_studio:chatbot_or_landing_page", "agency:seo"]',
  'the highest fee first; no fee is said; at most two ideas; not the brand that left nor our own');
select is(pg_temp.val(pg_temp.u('bh'), $$ select (c ->> 'total') || ' ' || jsonb_array_length(c -> 'rows') from (select public.home_cross_sell(2) c) y $$), '5 2', 'the total is of all, not of the rows');
select is(pg_temp.values_of($$ select public.home_cross_sell() is null $$), 'false false' || repeat(' true', 12), 'only for the Founder and the Business Head');

-- =====================================================================================================
-- 3. Brand cards
-- =====================================================================================================
create function pg_temp.card(p text, n int, k text) returns text language sql as $$
  select pg_temp.val(pg_temp.u(p), format('select (x -> %L)::text from jsonb_array_elements(public.home_brands_cards(50) -> ''rows'') x where x ->> ''id'' = %L', k, pg_temp.x(n))) $$;
select is(pg_temp.val(pg_temp.u('founder'), $$ select string_agg((x ->> 'name') || ' ' || coalesce(x ->> 'health', 'not reviewed'), ', ' order by o) from jsonb_array_elements(public.home_brands_cards(50) -> 'rows') with ordinality r(x, o) $$),
  'L3 Beta red, L3 Epsilon amber, L3 Delta not reviewed, L3 Gamma not reviewed, L3 Our own not reviewed, L3 Alpha green', 'the worst health first; a call older than 8 days is not reviewed; not the brand that left');
select is(pg_temp.card('dmh', 1, 'ads')::jsonb - 'spend_at',
  '{"accounts": 3, "other_currency": 1, "spend_today": 1900000, "not_read": 1, "cap": null, "no_cap": 1, "leads": null, "sales": [
    {"platform": "meta", "accounts": 2, "counted": 1, "spend": 1300000, "revenue": 2770000, "roas": 2.13},
    {"platform": "google", "accounts": 1, "counted": 1, "spend": 100000, "revenue": 900000, "roas": 9.00}]}'::jsonb,
  'Meta and Google each have a ROAS of their own, only their spend is added up; ROAS is the revenue of 7 days over their spend, not the average of the days; the one in dollars is only counted; the account that was not read is counted beside it, and no cap of a part is shown');
select is(pg_temp.card('am', 2, 'ads')::jsonb - 'spend_at', '{"accounts": 1, "other_currency": 0, "spend_today": 5000, "not_read": 0, "cap": 100000, "no_cap": 0, "sales": null, "leads": [{"platform": "meta", "accounts": 1, "counted": 1, "spend": 210000, "leads": 14, "cost": 15000}]}'::jsonb,
  'an account for leads has a cost per lead instead');
select is(pg_temp.card('founder', 4, 'ads')::jsonb - 'spend_at', '{"accounts": 1, "other_currency": 0, "spend_today": null, "not_read": 1, "cap": 100000, "no_cap": 0, "leads": null, "sales": [{"platform": "meta", "accounts": 1, "counted": 0, "spend": null, "revenue": null, "roas": null}]}'::jsonb,
  'an account that was not read for 3 hours has no number, never 0');
select is(pg_temp.card('emp', 1, 'content') || ' ' || pg_temp.card('emp', 1, 'units') || ' ' || pg_temp.card('emp', 1, 'category'), '{"planned": 2, "published": 1} ["agency", "studio"] "Food"', 'posts of this month in India, without cancelled ones');
select is(pg_temp.val(pg_temp.u('emp'), format($$ select string_agg(l ->> 'kind' || coalesce(' ' || (l ->> 'label'), ''), ', ' order by o) from jsonb_array_elements(public.home_brands_cards(9, array[%L]::uuid[]) -> 'rows' -> 0 -> 'links') with ordinality r(l, o) $$, pg_temp.x(1))),
  'google_ads, instagram Main', 'the links of the brand, by kind, without one that was taken away; one brand when asked for');
select is(pg_temp.values_of($$ select md5(coalesce(string_agg(x ->> 'id', ',' order by x ->> 'id'), '')) from jsonb_array_elements(public.home_brands_cards(50) -> 'rows') x $$),
  pg_temp.values_of($$ select md5(coalesce(string_agg(id::text, ',' order by id::text), '')) from public.brands where status <> 'churned' $$), 'each of the 14 roles has a card for exactly the brands it can open');
select is(pg_temp.values_of($$ select coalesce(string_agg(right(x ->> 'id', 1), '' order by x ->> 'id') filter (where x ->> 'ads' is not null), 'none') from jsonb_array_elements(public.home_brands_cards(50) -> 'rows') x $$),
  pg_temp.values_of($$ select coalesce(string_agg(distinct right(brand_id::text, 1), '' order by right(brand_id::text, 1)), 'none') from public.ad_accounts where brand_id in (select id from public.brands where status <> 'churned') $$), 'ads only where the role reads the ad accounts of the brand');
select is(pg_temp.val(pg_temp.u('ops'), $$ select string_agg(distinct coalesce(x ->> 'ads', 'null') || coalesce(x ->> 'content', 'null'), ',') || ' ' || count(*) from jsonb_array_elements(public.home_brands_cards(50) -> 'rows') x $$), 'nullnull 6',
  'Sales Ops open every brand and read neither its ads nor its posts (docs/04)');
select is((select string_agg(u.who, ' ' order by u.n) from users u where exists (
    select 1 from public.brands b where b.status <> 'churned'
      and pg_temp.val(u.id, format('select x ->> ''content'' is not null from jsonb_array_elements(public.home_brands_cards(50) -> ''rows'') x where x ->> ''id'' = %L', b.id))::boolean
          is distinct from case when pg_temp.owner_val(u.id, format('select public.can_see_brand(%L)', b.id))::boolean then pg_temp.owner_val(u.id, format('select public.can_see_brand_work(%L, ''social_media'')', b.id))::boolean end)), null,
  'posts only where the role reads the content of the brand');
select is(pg_temp.val(pg_temp.u('founder'), $$ select public.home_brands_cards(50)::text ~ 'fee' $$), 'false', 'a card has no fee, not even for the Founder');
select is(pg_temp.val(pg_temp.u('founder'), $$ select jsonb_array_length(public.home_brands_cards(2) -> 'rows') || ' ' || (public.home_brands_cards(2) ->> 'total') $$), '2 6', 'the total is of all brands, not of the cards');

-- =====================================================================================================
-- 4. Departments
-- =====================================================================================================
select is((select string_agg(u.who || ': ' || coalesce(pg_temp.val(u.id, $$ select string_agg(code, ' ' order by code) from public.departments_overview() $$), 'none'), ' | ' order by u.n) from users u where u.n in (3, 4, 9)),
  'dmh: influencer performance_ads seo social_media | oh: ai influencer performance_ads seo social_media studio tech | tl: social_media', 'the heads and the Team Lead have their own departments');
select is(pg_temp.values_of($$ select count(*) from public.departments_overview() $$),
  (select n || ' ' || n from (select count(*)::text as n from public.departments d join public.business_units u on u.id = d.unit_id where u.code <> 'management' and coalesce(d.active, true)) x) || ' 4 7 0 0 0 0 1 0 0 0 0 0',
  'the two have all but Management; nobody else has any');
select is(pg_temp.val(pg_temp.u('founder'), $$ select string_agg(code, ' ' order by o) from (select code, row_number() over () as o from public.departments_overview()) x where o <= 7 $$),
  'social_media performance_ads seo influencer studio ai tech', 'in the order of the branches and the menu');
create function pg_temp.dep(p text, c text) returns text language sql as $$
  select pg_temp.val(pg_temp.u(p), format($q$select concat_ws(' ', open, overdue, blocked, health, coalesce(lead_name, 'to confirm'), coalesce(update_state, '-'), coalesce((last_update - work.local_date(now()))::text, '-')) from public.departments_overview() where code = %L$q$, c)) $$;
select is(pg_temp.dep('tl', 'social_media'), (select '9 2 1 red ' || coalesce(display_name, full_name) || ' submitted 0' from public.people where id = pg_temp.u('tl')),
  'open, overdue and blocked; one both blocked and overdue counts twice for the health; the lead''s update of today');
select is(pg_temp.dep('founder', 'studio') || ' | ' || pg_temp.dep('founder', 'ai'), '2 0 1 amber to confirm - - | 0 0 0 green to confirm - -', 'without a lead there is no update to speak of; one blocked is amber, nothing is green');
select is(pg_temp.dep('oh', 'social_media') ~ ' not_shown -$', true, 'the Operations Head counts the work, and does not read the updates of another head''s people (docs/04)');
select is(pg_temp.val(pg_temp.u('tl'), $$ select string_agg(concat_ws(' ', role, is_lead, brands, open, overdue, blocked, update_state, last_update - work.local_date(now()), reads_work), ' | ' order by is_lead desc)
    from public.department_team((select id from public.departments where code = 'social_media')) where person_id in ('a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000010') $$),
  'team_lead t 0 1 0 0 submitted 0 t | employee f 1 8 2 1 ' || pg_temp.val(pg_temp.u('emp'), $$ select status from public.daily_update_board(work.local_date(now()), work.local_date(now())) where person_id = public.current_person_id() $$) || ' -3 t',
  'the lead first; an update that was begun and not sent is none; the brands are those the reader can open');
select is(pg_temp.val(pg_temp.u('founder'), $$ select brands from public.department_team((select id from public.departments where code = 'social_media')) where person_id = 'a0000000-0000-4000-8000-000000000010' $$), '2',
  'on the team of a brand up to the last day, that day included; not of one that ended yesterday');
select is((select string_agg(u.who || ' ' || v.n, ', ' order by u.n) from users u cross join lateral (select pg_temp.val(u.id, $$ select count(*) from public.department_team((select id from public.departments where code = 'studio')) $$) as n) v where v.n <> '0'),
  (select string_agg(w || ' ' || (select count(*) from public.people where department_id = pg_temp.dept('studio') and employment_status <> 'exited'), ', ' order by o) from unnest('{founder,bh,oh}'::text[]) with ordinality t(w, o)
   where (select count(*) from public.people where department_id = pg_temp.dept('studio') and employment_status <> 'exited') > 0),
  'a team is told only to whoever has the department');

-- =====================================================================================================
-- 5. Alerts, work, meetings, decisions
-- =====================================================================================================
select is(pg_temp.val(pg_temp.u('tl'), $$ select (a ->> 'total') || ' ' || (a ->> 'keys') || ' ' || (select string_agg(x ->> 'title', ', ' order by o) from jsonb_array_elements(a -> 'rows') with ordinality r(x, o)) || ' ' || (a -> 'rows' -> 0 ->> 'path')
    from (select public.home_alerts() a) y $$), '4 {"low": 1, "high": 1, "critical": 2} L3 alert 3, L3 alert 2, L3 alert 4, L3 alert 1 /tasks/KG-4202', 'the alerts of the scope, not only one''s own: the critical first, then what waits longest');
select is(pg_temp.values_of($$ select public.home_alerts() ->> 'total' $$), pg_temp.values_of($$ select count(*) from public.alerts where state in ('open', 'acknowledged', 'snoozed') $$),
  'every role has exactly the open alerts it can read: naming them by id first leaves none out');
select is(pg_temp.val(pg_temp.u('tl'), $$ select concat_ws(' ', w ->> 'mode', w ->> 'total', w ->> 'blocked', w ->> 'overdue', w ->> 'review') || ': ' || (select string_agg(x ->> 'key', ' ' order by o) from jsonb_array_elements(w -> 'rows') with ordinality r(x, o)) from (select public.home_work() w) y $$),
  'attention 5 1 2 3: KG-4202 KG-4201 KG-4203 KG-4213 KG-4214', 'a Team Lead: blocked, overdue and to review (KG-4213 names a Head of Sales, who may not decide on it), each once, soonest due first; not the work of another department on a brand of theirs, which they can open');
select is(pg_temp.val(pg_temp.u('emp'), $$ select concat_ws(' ', w ->> 'mode', w ->> 'total', coalesce(w ->> 'review', 'no review'), jsonb_array_length(w -> 'rows'), w -> 'rows' -> 0 ->> 'key', w -> 'rows' -> 1 ->> 'blocked', w -> 'rows' -> 0 ->> 'brand') from (select public.home_work(2) w) y $$),
  'mine 8 no review 2 KG-4202 true L3 Alpha', 'an Employee: my open tasks, soonest first');
select is(pg_temp.val(pg_temp.u('tl'), $$ select (m ->> 'total') || ': ' || (select string_agg(concat_ws(' ', x ->> 'title', x ->> 'kind', x ->> 'people'), ', ' order by o) from jsonb_array_elements(m -> 'rows') with ordinality r(x, o)) from (select public.home_meetings() m) y $$),
  '2: L3 first internal 2, L3 second client_call 3', 'my next meetings; people are who is invited and did not decline, guests and the organiser included, each once');
select is(pg_temp.val(pg_temp.u('tl'), $$ select string_agg(x ->> 'path', ' ') from jsonb_array_elements(public.home_records('my-meetings', 'today') -> 'rows') x $$), '/calendar/' || pg_temp.x(322), 'the list of a number opens the meeting itself (it named the id twice)');
select is((select string_agg(u.who || ' ' || coalesce(pg_temp.val(u.id, $$ select case when d is not null then concat_ws(' ', d ->> 'total', d ->> 'late', d -> 'rows' -> 0 ->> 'title', d -> 'rows' -> 0 ->> 'impact', d -> 'rows' -> 0 ->> 'can_decide') end from (select public.home_decisions() d) y $$), '-'), ', ' order by u.n) from users u where u.who in ('founder', 'dmh', 'hos', 'tl', 'emp', 'hr')),
  'founder 2 1 L3 late Costs a week true, dmh 1 0 L3 today false, hos 0 0, tl 1 1 L3 late Costs a week false, emp -, hr -', 'the two see all, whoever raises sees their own, nobody else any');

-- =====================================================================================================
-- 6. Waiting for my review
-- =====================================================================================================
insert into public.delegations (id, from_person_id, to_person_id, starts_on, ends_on, covers)
values (pg_temp.x(401), pg_temp.u('tl'), pg_temp.u('dmh'), pg_temp.d(-1), pg_temp.d(3), '{approvals}'), (pg_temp.x(402), pg_temp.u('emp'), pg_temp.u('tl'), pg_temp.d(-9), pg_temp.d(-1), '{approvals}');
create temp table reviews on commit drop as
select u.n, u.who, pg_temp.owner_val(u.id, $$ select string_agg(right(r.id::text, 2), ' ' order by r.id) from private.home_task_reviews() r $$) as now_says,
       pg_temp.owner_val(u.id, $$ select string_agg(right(t.id::text, 2), ' ' order by t.id) from public.tasks t
         where t.status in ('submitted', 'under_review') and public.my_role() in ('founder', 'business_head', 'digital_marketing_head', 'operations_head', 'account_manager', 'team_lead', 'employee')
           and (t.reviewer_id is null or t.reviewer_id = public.current_person_id() or public.delegated_to_me(t.reviewer_id, 'approvals') or not private.checker_decides(t.reviewer_id, t.id))
           and (private.approves_own(public.current_person_id()) or not private.worked_on_task(t.id, public.current_person_id()))
           and public.can_write_task(t.id, t.department_id, t.brand_id, t.project_id, t.milestone_id, t.unit_id, t.assignee_id, t.reviewer_id, 'approved', t.first_pass, t.approved_at) $$) as rule_says
from users u;
select is((select string_agg(format('%s: %s, not %s', who, now_says, rule_says), '; ') from reviews where now_says is distinct from rule_says), null, 'for every role, the work to review is what can_write_task lets that person approve');
select is((select string_agg(who || ' ' || now_says, ', ' order by n) from reviews where who in ('dmh', 'tl', 'am', 'emp', 'hos')), 'dmh 03 09 13 14, am 11 13 14, tl 03 13 14', 'also for whoever covers, and when the one it names may not decide; not their own work, nor one whose unit is not its department''s');

select * from finish();
rollback;

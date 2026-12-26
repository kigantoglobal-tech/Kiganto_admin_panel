-- P3-T02: what an ads sync writes (20261226020000_30_ads_sync, 20261226021000_14f_meta_cron).
--   A  who may call it, and the registry
--   B  the rows of the Meta connector itself, in the runner's own path: start, write, done, finish
--   C  the same rows twice; what people entered stays
--   D  launch day, fatigue, a campaign that is gone, another currency
--   E  an account's health: awaited, lost, back, a refused token
-- The rows between BEGIN and END are what sync-meta sends for its fixtures: meta.test.ts compares them with this
-- file, so change both. Tokens, names and figures are made up; everything is rolled back.
begin;
select plan(51);
update public.people set auth_user_id = id where id in ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000010');
create temp table sent (job text, n int, rows jsonb) on commit drop;
insert into sent values
-- BEGIN rows
  ('hourly', 1, $j$[{"kind":"account","name":"Example Tea Store","currency":"INR","time_zone":"Asia/Kolkata","status":"connected"},{"kind":"day","date":"2026-12-24","campaign":null,"campaign_name":null,"campaign_objective":null,"spend":"234560","impressions":10000,"clicks":250,"results":6,"leads":3,"purchases":6,"revenue":"849976","frequency":1.23},{"kind":"spend","at":"2026-12-24T09:00:00.000Z","spend":"234560"}]$j$),
  ('hourly', 2, $j$[{"kind":"day","date":"2026-12-24","campaign":"91001","campaign_name":"Campaign 1","campaign_objective":"OUTCOME_SALES","spend":"200000","impressions":8000,"clicks":200,"results":6,"leads":3,"purchases":6,"revenue":"849976","frequency":1.23},{"kind":"day","date":"2026-12-24","campaign":"91002","campaign_name":"Campaign 2","campaign_objective":"OUTCOME_TRAFFIC","spend":"34560","impressions":2000,"clicks":50,"results":42,"leads":0,"purchases":0,"revenue":"0","frequency":1.23}]$j$),
  ('daily', 1, $j$[{"kind":"account","name":"Example Tea Store","currency":"INR","time_zone":"Asia/Kolkata","status":"connected"},{"kind":"day","date":"2026-12-24","campaign":null,"campaign_name":null,"campaign_objective":null,"spend":"234560","impressions":10000,"clicks":250,"results":6,"leads":3,"purchases":6,"revenue":"849976","frequency":1.23},{"kind":"day","date":"2026-12-23","campaign":null,"campaign_name":null,"campaign_objective":null,"spend":"100001","impressions":9000,"clicks":200,"results":0,"leads":0,"purchases":0,"revenue":"0","frequency":1.23},{"kind":"day","date":"2026-12-18","campaign":null,"campaign_name":null,"campaign_objective":null,"spend":"50000","impressions":4000,"clicks":90,"results":0,"leads":0,"purchases":0,"revenue":"0","frequency":1.23}]$j$),
  ('daily', 2, $j$[{"kind":"day","date":"2026-12-24","campaign":"91001","campaign_name":"Campaign 1","campaign_objective":"OUTCOME_SALES","spend":"200000","impressions":8000,"clicks":200,"results":6,"leads":3,"purchases":6,"revenue":"849976","frequency":1.23},{"kind":"day","date":"2026-12-24","campaign":"91002","campaign_name":"Campaign 2","campaign_objective":"OUTCOME_TRAFFIC","spend":"34560","impressions":2000,"clicks":50,"results":42,"leads":0,"purchases":0,"revenue":"0","frequency":1.23}]$j$),
  ('daily', 3, $j$[{"kind":"day","date":"2026-12-23","campaign":"91001","campaign_name":"Campaign 1","campaign_objective":"OUTCOME_SALES","spend":"100001","impressions":9000,"clicks":200,"results":0,"leads":0,"purchases":0,"revenue":"0","frequency":1.23}]$j$),
  ('daily', 4, $j$[{"kind":"campaign","id":"91001","name":"Campaign 1","status":"ACTIVE","objective":"OUTCOME_SALES","daily_budget":"250000","started_on":"2026-12-21"},{"kind":"campaign","id":"91002","name":"Campaign 2","status":"PAUSED","objective":"OUTCOME_TRAFFIC","daily_budget":null,"started_on":"2026-03-01"}]$j$),
  ('daily', 5, $j$[{"kind":"campaign","id":"91003","name":"Old campaign","status":"ARCHIVED","objective":"LINK_CLICKS","daily_budget":null,"started_on":"2025-03-01"}]$j$),
  ('daily', 6, $j$[{"kind":"ad","id":"92001","name":"Diwali carousel","status":"active","format":"carousel","thumbnail_url":"https://cdn.example.test/t1.jpg?sig=1","spend_28d":"1200050","results_28d":4,"ctr_28d":1.5,"frequency_7d":3.61,"ctr_change_pct":-50},{"kind":"ad","id":"92002","name":"Tea film","status":"paused","format":"video","thumbnail_url":null,"spend_28d":"0","results_28d":0,"ctr_28d":null,"frequency_7d":null,"ctr_change_pct":null}]$j$),
  ('daily', 7, $j$[{"kind":"ad_gone","id":"92009","status":"deleted"}]$j$);
-- END rows

create function pg_temp.a(n int) returns public.ad_accounts language sql stable as $$
  select * from public.ad_accounts where id = ('ad000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.write(p_job text) returns int language sql volatile as $$
  select sum(public.ads_sync_write((pg_temp.a(1)).id, s.rows))::int from (select * from pg_temp.sent where job = p_job order by n) s;
$$;
create function pg_temp.health(n int) returns text language sql stable as $$
  select concat_ws(' ', a.connection_status, coalesce(a.last_error, '-'), a.last_synced_at is not null) from pg_temp.a(n) a;
$$;
-- An account entered as the owner of the table, undone: 'ok' or the SQLSTATE.
create function pg_temp.enter(p_platform text, p_id text) returns text language plpgsql as $$
declare res text;
begin
  insert into public.ad_accounts (brand_id, platform, external_id) values ((select id from public.brands order by id limit 1), p_platform::public.ad_platform, p_id);
  raise exception using errcode = 'XT003';
exception
  when sqlstate 'XT003' then return 'ok';
  when others then return sqlstate;
end $$;
create function pg_temp.audits() returns bigint language sql stable as $$
  select count(*) from public.audit_log where table_name in ('ad_accounts', 'ad_campaigns', 'ad_creatives');
$$;

-- =====================================================================================================
-- A. Who may call it, and the registry
-- =====================================================================================================
select is(
  (select string_agg(f || ' ' || r, ', ')
   from unnest(array['public.ads_sync_targets(text)', 'public.ads_sync_write(uuid, jsonb)', 'public.ads_sync_done(uuid, timestamptz, text, text, boolean)',
                     'public.ads_sync_token_refused(text, text)', 'private.ads_platform(text)', 'private.sync_registry_meta()']) f
   cross join unnest(array['anon', 'authenticated', 'service_role']) r
   where has_function_privilege(r, f, 'EXECUTE') is distinct from (r = 'service_role' and f like 'public.%')), null,
  'the ads sync functions: service_role only; the private ones: owner only');
select results_eq(
  $$ select job, function_name, provider, cadence, cron, token from private.sync_jobs() where provider = 'meta' and function_name = 'sync-meta' order by job $$,
  $$ values ('meta.insights.daily', 'sync-meta', 'meta', 'daily', '2,12,22,32,42,52 20-23 * * *', 'vault'),
            ('meta.spend.hourly', 'sync-meta', 'meta', 'hourly', '7,27,47 * * * *', 'vault') $$,
  'two jobs of sync-meta, at different minutes');

-- =====================================================================================================
-- B. The connector's rows, in the runner's path
-- =====================================================================================================
insert into public.ad_accounts (id, brand_id, platform, external_id, objective, daily_cap, owner_id)
select ('ad000000-0000-4000-8000-' || lpad(x.n::text, 12, '0'))::uuid, (select id from public.brands order by id limit 1), x.platform::public.ad_platform,
       x.external_id, 'sales', 500000, 'a0000000-0000-4000-8000-000000000010'
from (values (1, 'meta', '900000000000001'), (2, 'meta', '900000000000002'), (3, 'meta', '900000000000003'), (4, 'google', '9000000004')) x (n, platform, external_id);
select results_eq(
  $$ select external_id, objective, is_new, awaited from public.ads_sync_targets('meta') where external_id like '%90000000000000%' order by 1 $$,
  $$ values ('900000000000001', 'sales', true, true), ('900000000000002', 'sales', true, true), ('900000000000003', 'sales', true, true) $$,
  'the accounts the team entered, awaited ones too; not the other platform''s');
select is((select array_agg(pg_temp.enter(x.platform, x.id) order by x.n)
           from (values (1, 'meta', 'act_900000000000001'), (2, 'meta', ' 900000000000001'), (3, 'meta', '0900000000000001'), (4, 'google', '900-000-0004'),
                        (5, 'meta', '900000000000001'), (6, 'google', '9000000004'), (7, 'meta', '900000000000009')) x (n, platform, id)),
  '{23514,23514,23514,23514,23505,23505,ok}', 'digits only, for both platforms: another spelling is refused, the same number twice too');
select is((select count(*)::int from public.ads_sync_targets('youtube')), 0, 'a provider without ad accounts has none');

select vault.create_secret('Fixture-Ads-Token-0003', 'integ_meta_ads_test');
insert into public.integration_connections (id, provider, secret_ref) values ('c3020000-0000-4000-8000-000000000001', 'meta', 'integ_meta_ads_test');
create temp table run on commit drop as
  select (public.sync_start('c3020000-0000-4000-8000-000000000001', 'meta.spend.hourly') ->> 'run_id')::uuid as id;
select isnt((select id from run), null, 'the hourly job starts on the Meta connection');
select is(public.sync_start('c3020000-0000-4000-8000-000000000001', 'meta.insights.daily') ->> 'state', 'busy', 'and the nightly one waits for it');
select is(pg_temp.write('hourly'), 5, 'the hourly rows are written: account, its day, its spend, two campaign days');
select lives_ok($$ select public.ads_sync_done((pg_temp.a(1)).id, now() - interval '2 minutes') $$, 'the account is done');
select is(public.sync_finish((select id from run), 'ok', '{"rows_in": 5, "rows_upserted": 5}', null, null, p_complete_at => now() - interval '2 minutes'), true, 'the run is closed');
select results_eq(
  $$ select a.name, a.currency, a.connection_status::text, a.last_error, a.last_synced_at = now() - interval '2 minutes', c.status::text
     from pg_temp.a(1) a, public.integration_connections c where c.provider = 'meta' $$,
  $$ values ('Example Tea Store', 'INR', 'connected', null::text, true, 'connected') $$, 'account and connection are connected, and fresh');
select results_eq(
  $$ select spend_today, captured_at from public.ad_spend_intraday where ad_account_id = (pg_temp.a(1)).id $$,
  $$ values (234560::bigint, '2026-12-24T09:00:00Z'::timestamptz) $$, 'today''s spend, in paise');
select results_eq(
  $$ select c.external_id, m.spend, m.impressions, m.clicks, m.results, m.leads, m.purchases, m.revenue, m.frequency
     from public.ad_metrics_daily m left join public.ad_campaigns c on c.id = m.campaign_id
     where m.ad_account_id = (pg_temp.a(1)).id and m.date = '2026-12-24' order by 1 nulls first $$,
  $$ values (null::text, 234560::bigint, 10000::bigint, 250::bigint, 6::numeric, 3::numeric, 6::numeric, 849976::bigint, 1.23::numeric),
            ('91001', 200000, 8000, 200, 6, 3, 6, 849976, 1.23), ('91002', 34560, 2000, 50, 42, 0, 0, 0, 1.23) $$,
  'the day: the account''s total, and each campaign');
select results_eq(
  $$ select external_id, name, status, objective from public.ad_campaigns where ad_account_id = (pg_temp.a(1)).id order by 1 $$,
  $$ values ('91001', 'Campaign 1', null::text, 'OUTCOME_SALES'), ('91002', 'Campaign 2', null, 'OUTCOME_TRAFFIC') $$,
  'a campaign that spends before the nightly list has its row');

select cmp_ok(pg_temp.write('daily'), '>', 0, 'the nightly rows are written');
select results_eq(
  $$ select external_id, status, daily_budget from public.ad_campaigns where ad_account_id = (pg_temp.a(1)).id order by 1 $$,
  $$ values ('91001', 'ACTIVE', 250000::bigint), ('91002', 'PAUSED', null) $$,
  'campaigns as Meta has them; one that was archived before we knew it is not brought in');
select results_eq(
  $$ select external_ad_id, name, format::text, status, spend_28d, results_28d, ctr_28d, frequency_7d, ctr_change_pct, fatigued, studio_item_id
     from public.ad_creatives where ad_account_id = (pg_temp.a(1)).id order by 1 $$,
  $$ values ('92001', 'Diwali carousel', 'carousel', 'active', 1200050::bigint, 4::numeric, 1.500::numeric, 3.61::numeric, -50.00::numeric, true, null::uuid),
            ('92002', 'Tea film', 'video', 'paused', 0, 0, null, null, null, null, null) $$,
  'ads with their fatigue inputs; unknown stays empty; an ad that was gone before we knew it is not brought in');

-- =====================================================================================================
-- C. The same rows twice; what people entered stays
-- =====================================================================================================
update public.ad_campaigns set planned_launch_on = '2026-12-20', priority = true where external_id = '91001' and ad_account_id = (pg_temp.a(1)).id;
update public.ad_metrics_daily set qualified_leads = 2 where ad_account_id = (pg_temp.a(1)).id and campaign_id is null and date = '2026-12-24';
create temp table before on commit drop as
  select (select jsonb_agg(to_jsonb(m) - 'synced_at' order by m.id) from public.ad_metrics_daily m) as days,
         (select jsonb_agg(to_jsonb(c) order by c.id) from public.ad_campaigns c) as campaigns,
         (select jsonb_agg(to_jsonb(c) order by c.id) from public.ad_creatives c) as ads,
         (select jsonb_agg(to_jsonb(s) order by s.captured_at) from public.ad_spend_intraday s) as spend,
         pg_temp.audits() as audits;
select is(pg_temp.write('hourly') + pg_temp.write('daily'),
  (select count(*)::int from sent s, jsonb_array_elements(s.rows) r where r ->> 'kind' = 'day'), 'again: only the days say when they were read');
select results_eq(
  $$ select (select jsonb_agg(to_jsonb(m) - 'synced_at' order by m.id) from public.ad_metrics_daily m),
            (select jsonb_agg(to_jsonb(c) order by c.id) from public.ad_campaigns c), (select jsonb_agg(to_jsonb(c) order by c.id) from public.ad_creatives c),
            (select jsonb_agg(to_jsonb(s) order by s.captured_at) from public.ad_spend_intraday s), pg_temp.audits() $$,
  $$ select days, campaigns, ads, spend, audits from before $$, 'nothing doubled, nothing else changed, nothing audited');
select public.ads_sync_write((pg_temp.a(1)).id, (select jsonb_agg(r || '{"thumbnail_url": "https://cdn.example.test/other.jpg"}')
  from sent s, jsonb_array_elements(s.rows) r where r ->> 'kind' = 'ad' and r ->> 'id' = '92001'));
select is(pg_temp.audits(), (select audits from before), 'a new picture link alone writes nothing');
select is(public.ads_sync_write((pg_temp.a(1)).id,
  '[{"kind": "day", "date": "2026-12-24", "spend": "240000", "impressions": 11000, "clicks": 260, "results": 7, "leads": 3, "purchases": 7, "revenue": "900000", "frequency": 1.3}]'), 1,
  'a later answer for the same day');
select results_eq(
  $$ select count(*)::int, max(spend), max(purchases), max(qualified_leads) from public.ad_metrics_daily
     where ad_account_id = (pg_temp.a(1)).id and campaign_id is null and date = '2026-12-24' $$,
  $$ values (1, 240000::bigint, 7::numeric, 2::numeric) $$, 'replaces the day; the client CRM''s qualified leads stay');
select results_eq(
  $$ select planned_launch_on, priority from public.ad_campaigns where external_id = '91001' and ad_account_id = (pg_temp.a(1)).id $$,
  $$ values ('2026-12-20'::date, true) $$, 'and the team''s launch plan and priority stay');

-- =====================================================================================================
-- D. Launch day, fatigue, gone, another currency
-- =====================================================================================================
-- The fixtures are dated December 2026; the launch day depends on when the campaign's row was made.
update public.ad_campaigns set created_at = '2026-12-24T09:00:00Z', launched_on = null where ad_account_id = (pg_temp.a(1)).id;
select public.ads_sync_write((pg_temp.a(1)).id, '[{"kind": "campaign", "id": "91001", "name": "Campaign 1", "status": "ACTIVE", "started_on": "2026-12-21"},
  {"kind": "campaign", "id": "91002", "name": "Campaign 2", "status": "PAUSED", "started_on": "2026-12-17"}]');
select results_eq(
  $$ select external_id, launched_on from public.ad_campaigns where ad_account_id = (pg_temp.a(1)).id order by 1 $$,
  $$ values ('91001', '2026-12-23'::date), ('91002', null) $$,
  'the first day it was shown, not the day it was set to start; not known for one that began before we read');
select public.ads_sync_write((pg_temp.a(1)).id, '[{"kind": "ad", "id": "at-limit", "status": "active", "frequency_7d": 3.5, "ctr_change_pct": -60},
  {"kind": "ad", "id": "at-ctr", "status": "active", "frequency_7d": 4, "ctr_change_pct": -30}, {"kind": "ad", "id": "tired", "status": "active", "frequency_7d": 3.51, "ctr_change_pct": -30.01},
  {"kind": "ad", "id": "new", "status": "active", "frequency_7d": 4}]');
select results_eq(
  $$ select external_ad_id, fatigued from public.ad_creatives where external_ad_id in ('at-limit', 'at-ctr', 'tired', 'new') order by external_ad_id collate "C" $$,
  $$ values ('at-ctr', false), ('at-limit', false), ('new', null), ('tired', true) $$, 'fatigued: over 3.5 and down more than 30%, both known');
select is(public.ads_sync_write((pg_temp.a(1)).id, '[{"kind": "ad_gone", "id": "92001", "status": "deleted"}, {"kind": "ad_gone", "id": "92099", "status": "archived"},
  {"kind": "campaign", "id": "91001", "name": "Campaign 1", "status": "ARCHIVED"}]'), 2, 'an ad and a campaign that are gone');
select results_eq(
  $$ select (select status from public.ad_creatives where external_ad_id = '92001'), (select count(*)::int from public.ad_creatives where external_ad_id = '92099'),
            (select status from public.ad_campaigns where external_id = '91001' and ad_account_id = (pg_temp.a(1)).id) $$,
  $$ values ('deleted', 0, 'ARCHIVED') $$, 'say so, and a gone ad we never had makes no row');
select public.ads_sync_write((pg_temp.a(2)).id, '[{"kind": "account", "name": "Example Export Co", "currency": "USD", "status": "payment_issue"},
  {"kind": "day", "date": "2026-12-23", "spend": null, "impressions": 1000, "clicks": 30, "results": 0, "leads": 0, "purchases": 0, "revenue": null, "frequency": 1.23}]');
select public.ads_sync_done((pg_temp.a(2)).id, now());
select results_eq(
  $$ select a.currency, a.last_error, a.connection_status::text, m.spend, m.revenue, m.impressions from pg_temp.a(2) a join public.ad_metrics_daily m on m.ad_account_id = a.id $$,
  $$ values ('USD', 'currency_not_inr', 'payment_issue', null::bigint, null::bigint, 1000::bigint) $$, 'dollars: marked, counts kept, money empty and not 0');
select is((select count(*)::int from public.ad_spend_intraday where ad_account_id = (pg_temp.a(2)).id), 0, 'and no spend for the cap alert');
select is((select count(*)::int from public.ad_metrics_daily where ad_account_id in ((pg_temp.a(3)).id, (pg_temp.a(4)).id)), 0, 'no other account is touched');
-- The same campaign number in another account is another campaign.
select public.ads_sync_write((pg_temp.a(2)).id, '[{"kind": "day", "date": "2026-12-24", "campaign": "91001", "campaign_name": "Not campaign 1", "spend": null, "impressions": 7},
  {"kind": "campaign", "id": "91001", "name": "Not campaign 1", "status": "ACTIVE", "started_on": "2026-12-24"}]');
select results_eq(
  $$ select a.external_id, c.name, m.impressions from public.ad_metrics_daily m join public.ad_campaigns c on c.id = m.campaign_id join public.ad_accounts a on a.id = m.ad_account_id
     where c.external_id = '91001' and m.date = '2026-12-24' order by 1 $$,
  $$ values ('900000000000001', 'Campaign 1', 8000::bigint), ('900000000000002', 'Not campaign 1', 7) $$, 'each day is on the campaign of its own account');

-- 35 days until a nightly read was finished, whatever days are stored (review M-1).
create function pg_temp.fresh(n int) returns text language sql stable as $$
  select concat_ws(' ', t.is_new, t.awaited, (pg_temp.a(n)).history_read_at is not null) from public.ads_sync_targets((pg_temp.a(n)).platform::text || case n when 4 then '_ads' else '' end) t
  where t.ad_account_id = (pg_temp.a(n)).id;
$$;
insert into public.ad_accounts (id, brand_id, platform, external_id)
select ('ad000000-0000-4000-8000-00000000000' || n)::uuid, (pg_temp.a(1)).brand_id, 'meta', '90000000000000' || n from generate_series(5, 6) n;
select public.ads_sync_write((pg_temp.a(5)).id, '[{"kind": "account", "currency": "INR", "status": "connected"}, {"kind": "day", "date": "2026-11-01", "spend": "1"}]');
select public.ads_sync_done((pg_temp.a(5)).id, now());
select is(pg_temp.fresh(5), 't f f', 'an hourly read that wrote old days: still new, no longer awaited');
select public.ads_sync_done((pg_temp.a(5)).id, null, 'graph.100', null, true);
select is(pg_temp.fresh(5), 't f f', 'a nightly read that failed half way: still new');
select public.ads_sync_done((pg_temp.a(5)).id, now(), p_history_read => true);
select is(pg_temp.fresh(5), 'f f t', 'a nightly read to the end: not new');
update public.ad_accounts set history_read_at = now() - interval '3 days' where id = (pg_temp.a(5)).id;
select public.ads_sync_done((pg_temp.a(5)).id, now(), p_history_read => true);
select is((pg_temp.a(5)).history_read_at, now() - interval '3 days', 'the first one counts');
select is(pg_temp.fresh(4), 't t f', 'the same for Google Ads: new');
select public.ads_sync_write((pg_temp.a(4)).id, '[{"kind": "account", "name": "Example Google", "currency": "INR", "status": "connected"}]');
select public.ads_sync_done((pg_temp.a(4)).id, now(), p_history_read => true);
select is(pg_temp.fresh(4), 'f f t', 'until its own nightly read is finished');
select throws_ok($$ select public.ads_sync_write(gen_random_uuid(), '[]') $$, '22023', null, 'an account nobody entered is refused');
select throws_ok($$ select public.ads_sync_write((pg_temp.a(1)).id, (select jsonb_agg('{}'::jsonb) from generate_series(1, 501))) $$, '22023', null, 'and so are more than 500 rows');

-- =====================================================================================================
-- E. An account's health
-- =====================================================================================================
select public.ads_sync_done((pg_temp.a(3)).id, null, 'graph.100', 'access_removed');
select is(pg_temp.health(3), 'request_sent graph.100 f', 'never read: access is awaited, not lost');
select public.ads_sync_done((pg_temp.a(1)).id, null, 'graph.200', 'access_removed');
select is(pg_temp.health(1), 'access_removed graph.200 t', 'read before: access was removed');
select is(pg_temp.health(2), 'payment_issue currency_not_inr t', 'on that account only');
select public.ads_sync_write((pg_temp.a(1)).id, '[{"kind": "account", "name": null, "currency": "INR", "status": "connected"}]');
select public.ads_sync_done((pg_temp.a(1)).id, now());
select is(pg_temp.health(1) || ' ' || (pg_temp.a(1)).name, 'connected - t Example Tea Store', 'access given back: connected again');
select public.ads_sync_done((pg_temp.a(1)).id, null, 'Error for Example Tea Store', null);
select is(pg_temp.health(1), 'connected unspecified_error t', 'a fault changes no health, and a provider''s text is not kept');
select public.ads_sync_token_refused('meta', 'graph.190');
select is(pg_temp.health(1) || ', ' || pg_temp.health(2) || ', ' || pg_temp.health(3) || ', ' || pg_temp.health(4),
  'token_expired graph.190 t, token_expired graph.190 t, request_sent graph.100 f, connected - t', 'a refused token: every Meta account that worked, and no other');
select public.ads_sync_done((pg_temp.a(1)).id, now() + interval '1 day');
select is(pg_temp.health(1) || ' ' || ((pg_temp.a(1)).last_synced_at <= now()), 'connected - t true', 'an account read to its end has a working token; never fresh in the future');
create temp table quiet on commit drop as select pg_temp.audits() as n;
select public.ads_sync_done((pg_temp.a(1)).id, now() + interval '1 minute');
select is(pg_temp.audits(), (select n from quiet), 'the same news within the hour writes nothing');
create function pg_temp.as_dmh(q text) returns text language plpgsql as $$
declare res text := 'ok';
begin
  perform set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-000000000003", "role": "authenticated"}', true);
  execute 'set local role authenticated';
  begin execute q; exception when others then res := sqlstate; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.as_person(q text) returns text language plpgsql as $$
declare res text := 'ok';
begin
  perform set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-000000000001", "role": "authenticated"}', true);
  execute 'set local role authenticated';
  begin execute q; exception when others then res := sqlstate; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
select is(pg_temp.as_person($$ select public.ads_sync_write(gen_random_uuid(), '[]') $$) || ' '
  || pg_temp.as_person($$ insert into public.ad_spend_intraday values (gen_random_uuid(), now(), 1) $$), '42501 42501', 'nobody signed in writes them, the Founder included');
select is((select count(*)::int from public.sync_runs r where r.provider = 'meta' and to_jsonb(r)::text like '%Fixture-Ads-Token%')
  + (select count(*)::int from public.audit_log l where to_jsonb(l)::text like '%Fixture-Ads-Token%'), 0, 'the token is in no run and no audit row');
-- Only the sync says that the history was read.
select is(pg_temp.as_dmh($$ update public.ad_accounts set history_read_at = now() where id = 'ad000000-0000-4000-8000-000000000001' $$) || ' '
  || pg_temp.as_dmh($$ update public.ad_accounts set daily_cap = 600000 where id = 'ad000000-0000-4000-8000-000000000001' $$), '42501 ok', 'the Digital Marketing Head sets the cap, not history_read_at');
-- The only account awaits access (review M-4): the runner closes such a run as no_accounts. The connection was set
-- up 2 days ago and its first nightly run failed: late, and no longer late after that run.
update public.integration_connections set created_at = now() - interval '2 days', connected_at = now() - interval '2 days' where provider = 'meta';
insert into public.sync_runs (provider, job, connection_id, status, started_at, finished_at)
values ('meta', 'meta.insights.daily', 'c3020000-0000-4000-8000-000000000001', 'failed', now() - interval '2 days', now() - interval '2 days');
create function pg_temp.late() returns text language sql stable as $$
  select coalesce(string_agg(job, ' '), '-') from private.stale_sources(now()) where provider = 'meta' and job = 'meta.insights.daily';
$$;
create temp table waiting on commit drop as
  select pg_temp.late() as before, (public.sync_start('c3020000-0000-4000-8000-000000000001', 'meta.insights.daily') ->> 'run_id')::uuid as id;
select public.sync_finish((select id from waiting), 'partial', '{"targets_total": 1, "targets_failed": 1}', 'no_accounts', null, p_up_to_date => true);
select results_eq(
  $$ select w.before, pg_temp.late(), c.status::text, c.last_error, c.last_ok_at = now() from waiting w, public.integration_connections c where c.provider = 'meta' $$,
  $$ values ('meta.insights.daily', '-', 'connected', 'no_accounts', true) $$, 'nothing to read yet: the connection works and says so, and no source is late');
select * from finish();
rollback;

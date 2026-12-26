-- P3-T03: what the Google Ads sync adds (20261226160000_30b_google_ads, 20261226161000_14g_google_ads_cron).
--   A  who may call it, and the registry
--   B  the rows of the Google Ads connector itself, in the runner's own path, with its operations
--   C  the same rows twice; the impression share on its own keys
--   D  health: a closed account, a refused key, and nothing on Meta's side
-- What it shares with Meta is tested in 03_ads_sync.test.sql. The rows between BEGIN and END are what
-- sync-google-ads sends for its fixtures: google.test.ts compares them with this file, so change both. Keys, names
-- and figures are made up; everything is rolled back.
begin;
select plan(26);
update public.people set auth_user_id = id where id = 'a0000000-0000-4000-8000-000000000001';
create temp table sent (job text, n int, rows jsonb) on commit drop;
insert into sent values
-- BEGIN rows
  ('hourly', 1, $j$[{"kind":"account","name":"Example Tea Store","currency":"INR","time_zone":"Asia/Calcutta","status":"connected"},{"kind":"day","date":"2026-12-24","campaign":"70001","campaign_name":"Campaign 1","campaign_objective":"SEARCH","spend":"200001","impressions":8000,"clicks":200,"results":6.5,"leads":2,"purchases":4,"revenue":"849976","frequency":null,"search_impression_share":0.0999},{"kind":"day","date":"2026-12-24","campaign":"70002","campaign_name":"Campaign 2","campaign_objective":"PERFORMANCE_MAX","spend":"34560","impressions":2000,"clicks":50,"results":3,"leads":1,"purchases":0,"revenue":"0","frequency":null,"search_impression_share":null},{"kind":"day","date":"2026-12-24","campaign":null,"campaign_name":null,"campaign_objective":null,"spend":"234561","impressions":10000,"clicks":250,"results":9.5,"leads":3,"purchases":4,"revenue":"849976","frequency":null,"search_impression_share":0.0999},{"kind":"spend","at":"2026-12-24T09:00:00.000Z","spend":"234561"}]$j$),
  ('daily', 1, $j$[{"kind":"account","name":"Example Tea Store","currency":"INR","time_zone":"Asia/Calcutta","status":"connected"},{"kind":"day","date":"2026-12-24","campaign":"70001","campaign_name":"Campaign 1","campaign_objective":"SEARCH","spend":"200001","impressions":8000,"clicks":200,"results":6.5,"leads":2,"purchases":4,"revenue":"849976","frequency":null,"search_impression_share":0.0999},{"kind":"day","date":"2026-12-24","campaign":"70002","campaign_name":"Campaign 2","campaign_objective":"PERFORMANCE_MAX","spend":"34560","impressions":2000,"clicks":50,"results":3,"leads":1,"purchases":0,"revenue":"0","frequency":null,"search_impression_share":null},{"kind":"day","date":"2026-12-23","campaign":"70001","campaign_name":"Campaign 1","campaign_objective":"SEARCH","spend":"100000","impressions":9000,"clicks":200,"results":0,"leads":0,"purchases":0,"revenue":"0","frequency":null,"search_impression_share":0.4568},{"kind":"day","date":"2026-12-10","campaign":"70001","campaign_name":"Campaign 1","campaign_objective":"SEARCH","spend":"41010","impressions":3000,"clicks":80,"results":0,"leads":0,"purchases":0,"revenue":"0","frequency":null,"search_impression_share":null},{"kind":"day","date":"2026-12-24","campaign":null,"campaign_name":null,"campaign_objective":null,"spend":"234561","impressions":10000,"clicks":250,"results":9.5,"leads":3,"purchases":4,"revenue":"849976","frequency":null,"search_impression_share":0.0999},{"kind":"day","date":"2026-12-23","campaign":null,"campaign_name":null,"campaign_objective":null,"spend":"100000","impressions":9000,"clicks":200,"results":0,"leads":0,"purchases":0,"revenue":"0","frequency":null,"search_impression_share":0.4568},{"kind":"day","date":"2026-12-17","campaign":null,"campaign_name":null,"campaign_objective":null,"spend":"50000","impressions":4000,"clicks":90,"results":0,"leads":0,"purchases":0,"revenue":"0","frequency":null,"search_impression_share":null},{"kind":"day","date":"2026-12-10","campaign":null,"campaign_name":null,"campaign_objective":null,"spend":"41010","impressions":3000,"clicks":80,"results":0,"leads":0,"purchases":0,"revenue":"0","frequency":null,"search_impression_share":null}]$j$),
  ('daily', 2, $j$[{"kind":"campaign","id":"70001","name":"Campaign 1","status":"ACTIVE","objective":"SEARCH","daily_budget":"250000","started_on":"2026-12-21"},{"kind":"campaign","id":"70002","name":"Campaign 2","status":"PAUSED","objective":"PERFORMANCE_MAX","daily_budget":null,"started_on":"2026-03-01"},{"kind":"campaign","id":"70003","name":"Old campaign","status":"DELETED","objective":"DISPLAY","daily_budget":"10000","started_on":"2025-03-01"}]$j$);
-- END rows

create function pg_temp.a(n int) returns public.ad_accounts language sql stable as $$
  select * from public.ad_accounts where id = ('ad000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.write(p_job text) returns int language sql volatile as $$
  select sum(public.ads_sync_write_google((pg_temp.a(11)).id, s.rows))::int from (select * from pg_temp.sent where job = p_job order by n) s;
$$;
create function pg_temp.health(n int) returns text language sql stable as $$
  select concat_ws(' ', a.connection_status, coalesce(a.last_error, '-'), a.last_synced_at is not null) from pg_temp.a(n) a;
$$;

-- =====================================================================================================
-- A. Who may call it, and the registry
-- =====================================================================================================
select is(
  (select string_agg(f || ' ' || r, ', ')
   from unnest(array['public.ads_sync_write_google(uuid, jsonb)', 'public.sync_run_operations(text, int)', 'private.sync_registry_google_ads()']) f
   cross join unnest(array['anon', 'authenticated', 'service_role']) r
   where has_function_privilege(r, f, 'EXECUTE') is distinct from (r = 'service_role' and f like 'public.%')), null,
  'writing: service_role only; the registry: owner only');
select results_eq(
  $$ select job, function_name, provider, cadence, cron, token from private.sync_jobs() where provider = 'google_ads' order by job $$,
  $$ values ('google_ads.metrics.daily', 'sync-google-ads', 'google_ads', 'daily', '4,24,34,54 20-23 * * *', 'vault'),
            ('google_ads.spend.hourly', 'sync-google-ads', 'google_ads', 'hourly', '14,44 * * * *', 'vault') $$,
  'two Google Ads jobs, at different minutes');
select is(
  (select string_agg(g.role || ' ' || c.col, ', ')
   from (values ('authenticated', true), ('anon', false)) g (role, may)
   cross join (values ('public.sync_runs', 'operations'), ('public.ad_metrics_daily', 'search_impression_share')) c (tab, col)
   where has_column_privilege(g.role, c.tab, c.col, 'SELECT') is distinct from g.may), null, 'the two new columns: readable as the ones beside them');

-- =====================================================================================================
-- B. The connector's rows, in the runner's path
-- =====================================================================================================
insert into public.ad_accounts (id, brand_id, platform, external_id, objective, daily_cap)
select ('ad000000-0000-4000-8000-' || lpad(x.n::text, 12, '0'))::uuid, (select id from public.brands order by id limit 1), x.platform::public.ad_platform,
       x.external_id, 'sales', 500000
from (values (11, 'google', '9000000011'), (12, 'google', '9000000012'), (13, 'google', '9000000013'), (14, 'meta', '900000000000014')) x (n, platform, external_id);
update public.ad_accounts set connection_status = 'connected', last_synced_at = now() where id = (pg_temp.a(14)).id;
select results_eq(
  $$ select external_id from public.ads_sync_targets('google_ads') where external_id like '%90000000%' order by 1 $$,
  $$ values ('9000000011'), ('9000000012'), ('9000000013') $$, 'the Google accounts the team entered, and not Meta''s');
select vault.create_secret('{"client_id": "fixture-client-0004", "client_secret": "Fixture-Google-Secret-0004", "refresh_token": "Fixture-Google-Refresh-0004"}', 'integ_google_ads_test');
insert into public.integration_connections (id, provider, account_ref, secret_ref)
values ('c3030000-0000-4000-8000-000000000001', 'google_ads', '900-000-0001', 'integ_google_ads_test');
create temp table run on commit drop as
  select (public.sync_start('c3030000-0000-4000-8000-000000000001', 'google_ads.spend.hourly') ->> 'run_id')::uuid as id;
select is((select operations from public.sync_runs where id = (select id from run)), null, 'a run that has counted nothing says nothing');
select is(pg_temp.write('hourly'), 5, 'the hourly rows are written: account, two campaign days, its day, its spend');
select public.sync_run_operations('google_ads', 4), public.sync_run_operations('meta', 50);
select is((select operations from public.sync_runs where id = (select id from run)), 4, 'its operations so far');
select public.sync_run_operations('google_ads', 9), public.sync_run_operations('google_ads', 9);
select lives_ok($$ select public.ads_sync_done((pg_temp.a(11)).id, now()) $$, 'the account is done');
select is(public.sync_finish((select id from run), 'ok', '{"rows_in": 5, "rows_upserted": 5, "targets_total": 1, "targets_failed": 0}', null, null), true, 'the run is closed');
select public.sync_run_operations('google_ads', 99);
select results_eq(
  $$ select rows_in, targets_total, targets_failed, operations, status::text from public.sync_runs where id = (select id from run) $$,
  $$ values (5, 1, 0, 9, 'ok') $$, 'with its operations: the same number twice adds nothing, and a closed run does not change');
select results_eq(
  $$ select a.name, a.currency, a.connection_status::text, a.last_error, s.spend_today from pg_temp.a(11) a join public.ad_spend_intraday s on s.ad_account_id = a.id $$,
  $$ values ('Example Tea Store', 'INR', 'connected', null::text, 234561::bigint) $$, 'connected, with today''s spend in paise');
select results_eq(
  $$ select c.external_id, m.spend, m.impressions, m.clicks, m.results, m.leads, m.purchases, m.revenue, m.frequency, m.search_impression_share
     from public.ad_metrics_daily m left join public.ad_campaigns c on c.id = m.campaign_id
     where m.ad_account_id = (pg_temp.a(11)).id order by 1 nulls first $$,
  $$ values (null::text, 234561::bigint, 10000::bigint, 250::bigint, 9.5::numeric, 3::numeric, 4::numeric, 849976::bigint, null::numeric, 0.0999::numeric),
            ('70001', 200001, 8000, 200, 6.5, 2, 4, 849976, null, 0.0999), ('70002', 34560, 2000, 50, 3, 1, 0, 0, null, null) $$,
  'the day: the account''s total and each campaign; no share where Google has none');
select cmp_ok(pg_temp.write('daily'), '>', 0, 'the nightly rows are written');
select results_eq(
  $$ select external_id, name, status, objective, daily_budget from public.ad_campaigns where ad_account_id = (pg_temp.a(11)).id order by 1 $$,
  $$ values ('70001', 'Campaign 1', 'ACTIVE', 'SEARCH', 250000::bigint), ('70002', 'Campaign 2', 'PAUSED', 'PERFORMANCE_MAX', null) $$,
  'campaigns in the words of both platforms; one that was removed before we knew it is not brought in');

-- =====================================================================================================
-- C. The same rows twice; the share on its own keys
-- =====================================================================================================
create temp table before on commit drop as
  select (select jsonb_agg(to_jsonb(m) - 'synced_at' order by m.id) from public.ad_metrics_daily m) as days,
         (select jsonb_agg(to_jsonb(c) order by c.id) from public.ad_campaigns c) as campaigns,
         (select jsonb_agg(to_jsonb(s) order by s.captured_at) from public.ad_spend_intraday s) as spend,
         (select count(*) from public.audit_log where table_name in ('ad_accounts', 'ad_campaigns')) as audits;
select pg_temp.write('hourly'), pg_temp.write('daily');
select results_eq(
  $$ select (select jsonb_agg(to_jsonb(m) - 'synced_at' order by m.id) from public.ad_metrics_daily m), (select jsonb_agg(to_jsonb(c) order by c.id) from public.ad_campaigns c),
            (select jsonb_agg(to_jsonb(s) order by s.captured_at) from public.ad_spend_intraday s),
            (select count(*) from public.audit_log where table_name in ('ad_accounts', 'ad_campaigns')) $$,
  $$ select days, campaigns, spend, audits from before $$, 'again: nothing doubled, nothing changed, nothing audited');
-- The same campaign id in another account, and the same day of its total.
select public.ads_sync_write_google((pg_temp.a(12)).id, '[{"kind": "account", "name": "Example Export Co", "currency": "USD", "status": "connected"},
  {"kind": "day", "date": "2026-12-24", "campaign": "70001", "spend": null, "impressions": 5, "search_impression_share": 0.7},
  {"kind": "day", "date": "2026-12-24", "spend": null, "impressions": 5, "search_impression_share": 0.8}]');
select results_eq(
  $$ select a.external_id, c.external_id, m.search_impression_share, m.spend
     from public.ad_metrics_daily m join public.ad_accounts a on a.id = m.ad_account_id left join public.ad_campaigns c on c.id = m.campaign_id
     where m.date = '2026-12-24' and a.external_id like '900000001_' and (c.external_id = '70001' or m.campaign_id is null) order by 1, 2 nulls first $$,
  $$ values ('9000000011', null::text, 0.0999::numeric, 234561::bigint), ('9000000011', '70001', 0.0999, 200001),
            ('9000000012', null, 0.8, null), ('9000000012', '70001', 0.7, null) $$, 'two accounts with the same campaign id stay apart; dollars are not converted');
select public.ads_sync_write_google((pg_temp.a(12)).id, '[{"kind": "day", "date": "2026-12-24", "impressions": 6}]');
select results_eq(
  $$ select impressions, search_impression_share from public.ad_metrics_daily where ad_account_id = (pg_temp.a(12)).id and campaign_id is null $$,
  $$ values (6::bigint, null::numeric) $$, 'a later answer without a share: not known any more, not the old one');
select throws_ok($$ select public.ads_sync_write_google((pg_temp.a(14)).id, '[]') $$, '22023', null, 'a Meta account is refused');
select throws_ok($$ select public.ads_sync_write_google(gen_random_uuid(), '[]') $$, '22023', null, 'and so is one that nobody entered');
select throws_ok($$ select public.ads_sync_write_google((pg_temp.a(11)).id, '{"kind": "day"}') $$, '22023', null, 'and so are rows that are no list');

-- =====================================================================================================
-- D. Health
-- =====================================================================================================
select public.ads_sync_done((pg_temp.a(11)).id, null, 'google.924', 'disconnected');
select is(pg_temp.health(11), 'disconnected google.924 t', 'an account that Google closed says so');
select public.ads_sync_done((pg_temp.a(13)).id, null, 'google.902', 'access_removed');
select is(pg_temp.health(13), 'request_sent google.902 f', 'one that is not linked yet is still awaited');
select public.ads_sync_done((pg_temp.a(11)).id, null, 'google.932', null);
select is(pg_temp.health(11), 'disconnected google.932 t', 'a fault of our own project changes no health');
update public.ad_accounts set connection_status = 'connected' where id = (pg_temp.a(11)).id;
select public.ads_sync_token_refused('google_ads', 'google.1718');
select is(pg_temp.health(11) || ', ' || pg_temp.health(13) || ', ' || pg_temp.health(14), 'token_expired google.1718 t, request_sent google.902 f, connected - t',
  'a refused key: the Google accounts that worked, and none of Meta''s');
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
select is(pg_temp.as_person($$ select public.ads_sync_write_google(gen_random_uuid(), '[]') $$) || ' '
  || pg_temp.as_person($$ update public.sync_runs set operations = 0 $$), '42501 42501', 'nobody signed in writes them, the Founder included');
select is((select count(*)::int from public.sync_runs r where to_jsonb(r)::text like '%Fixture-Google%')
  + (select count(*)::int from public.audit_log l where to_jsonb(l)::text like '%Fixture-Google%'), 0, 'the key is in no run and no audit row');
select * from finish();
rollback;

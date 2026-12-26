-- P3-T06: what sync-seo writes (20261226171000_32_seo_sync, 20261226172000_14g_seo_cron).
--   A  who may call it, and the registry
--   B  the connectors' own rows, in the runner's path: start, write, done, finish; two sources in one row
--   C  the same rows twice; a missing day; what people entered stays
--   D  a site's health: awaited, read, access lost, back, another property in the middle of a run
--   E  integration_stale covers both sources, with no rule of its own
-- The rows between BEGIN and END are what sync-seo sends for its fixtures: seo.test.ts compares them with this file,
-- so change both. Keys, websites and figures are made up; everything is rolled back.
begin;
select plan(38);
create temp table sent (provider text, n int, rows jsonb) on commit drop;
insert into sent values
-- BEGIN rows
  ('search_console', 1, $j$[{"kind":"day","date":"2026-12-18","clicks":40,"impressions":1000,"position":8.123456},{"kind":"day","date":"2026-12-19","clicks":42,"impressions":1100,"position":7.9},{"kind":"day","date":"2026-12-21","clicks":55,"impressions":1200,"position":6.5},{"kind":"day","date":"2026-12-22","clicks":0,"impressions":12,"position":21}]$j$),
  ('search_console', 2, $j$[{"kind":"keyword","keyword":"assam tea","position":2.96,"checked_on":"2026-12-22"},{"kind":"keyword","keyword":"tea (loose) 1kg","position":11.4,"checked_on":"2026-12-22"}]$j$),
  ('ga4', 1, $j$[{"kind":"day","date":"2026-12-21","sessions":61,"key_events":2},{"kind":"day","date":"2026-12-22","sessions":58,"key_events":1.5},{"kind":"day","date":"2026-12-23","sessions":70,"key_events":0}]$j$);
-- END rows

create function pg_temp.site(n int) returns public.seo_sites language sql stable as $$
  select * from public.seo_sites where id = ('5e000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.property(p_provider text) returns text language sql stable as $$
  select case p_provider when 'ga4' then s.ga4_property_id else s.gsc_property end from pg_temp.site(1) s;
$$;
create function pg_temp.write(p_provider text, p_property text default null) returns int language sql volatile as $$
  select sum(public.seo_sync_write((pg_temp.site(1)).id, p_provider, coalesce(p_property, pg_temp.property(p_provider)), 'example-tea.test', s.rows))::int
  from (select * from pg_temp.sent where provider = p_provider order by n) s;
$$;
create function pg_temp.done(p_provider text, p_error text default null, p_property text default null) returns text language plpgsql as $$
declare
  s public.seo_sites;
begin
  perform public.seo_sync_done((pg_temp.site(1)).id, p_provider, coalesce(p_property, pg_temp.property(p_provider)), 'example-tea.test',
                               case when p_error is null then now() + interval '1 day' end, p_error);
  s := pg_temp.site(1);
  return concat_ws(' ', s.connection_status, s.gsc_synced_at is not null, coalesce(s.gsc_error, '-'), s.ga4_synced_at is not null, coalesce(s.ga4_error, '-'));
end $$;
create function pg_temp.days() returns text language sql stable as $$
  select string_agg(concat_ws(' ', to_char(m.date, 'DD'), coalesce(m.clicks::text, '-'), coalesce(m.impressions::text, '-'), coalesce(m.avg_position::text, '-'),
                              coalesce(m.organic_sessions::text, '-'), coalesce(m.organic_conversions::text, '-')), ' | ' order by m.date)
  from public.seo_metrics_daily m where m.site_id = (pg_temp.site(1)).id;
$$;

-- =====================================================================================================
-- A. Who may call it, and the registry
-- =====================================================================================================
select is(
  (select string_agg(f || ' ' || r, ', ')
   from unnest(array['public.seo_sync_targets(text)', 'public.seo_sync_write(uuid, text, text, text, jsonb)', 'public.seo_sync_done(uuid, text, text, text, timestamptz, text)',
                     'private.seo_site_reads(uuid, text, text, text)', 'private.sync_registry_seo()', 'private.forget_seo_property()']) f
   cross join unnest(array['anon', 'authenticated', 'service_role']) r
   where has_function_privilege(r, f, 'EXECUTE') is distinct from (r = 'service_role' and f like 'public.%')), null,
  'the SEO sync functions: service_role only; the private ones: owner only');
select results_eq(
  $$ select job, function_name, provider, cadence, cron, token from private.sync_jobs() where function_name = 'sync-seo' order by job $$,
  $$ values ('ga4.organic.daily', 'sync-seo', 'ga4', 'daily', '3,23,43 20-22 * * *', 'vault'),
            ('gsc.search.daily', 'sync-seo', 'search_console', 'daily', '9,19,29,39,49,59 20-22 * * *', 'vault') $$,
  'two nightly jobs, one per connection');
select is(
  (select string_agg(a.job || ' ' || b.job, ', ') from private.sync_jobs() a join private.sync_jobs() b on a.job < b.job
   where string_to_array(split_part(a.cron, ' ', 1), ',') && string_to_array(split_part(b.cron, ' ', 1), ',')
     and 'sync-seo' in (a.function_name, b.function_name)), null,
  'no other sync job runs in the same minute');

-- =====================================================================================================
-- B. The connectors' rows, in the runner's path
-- =====================================================================================================
insert into public.seo_sites (id, brand_id, domain, gsc_property, ga4_property_id)
select ('5e000000-0000-4000-8000-' || lpad(x.n::text, 12, '0'))::uuid, (select id from public.brands order by id limit 1), x.domain, x.gsc, x.ga4
from (values (1, 'example-tea.test', 'sc-domain:example-tea.test', '300000001'), (2, 'example-shoes.test', null, null),
             (3, 'example-closed.test', 'sc-domain:example-closed.test', null)) x(n, domain, gsc, ga4);
insert into public.seo_keywords (site_id, keyword, target_position, active)
select (pg_temp.site(1)).id, x.k, 10, x.a from (values ('assam tea', true), ('tea (loose) 1kg', true), ('old word', false), ('never seen', true)) x(k, a);
select results_eq(
  $$ select property, domain, is_new, awaited, keywords from public.seo_sync_targets('search_console') $$,
  $$ values ('sc-domain:example-tea.test', 'example-tea.test', true, true, '{assam tea,never seen,tea (loose) 1kg}'::text[]),
            ('sc-domain:example-closed.test', 'example-closed.test', true, true, '{}'::text[]) $$,
  'Search Console''s sites: those with a property, new and awaited, with their tracked keywords');
select results_eq($$ select property, is_new, keywords from public.seo_sync_targets('ga4') $$, $$ values ('300000001', true, '{}'::text[]) $$, 'Google Analytics'' sites');
select is((select count(*)::int from public.seo_sync_targets('meta')), 0, 'no site for another provider');

create function pg_temp.connect(p_provider text) returns jsonb language plpgsql as $$
declare
  c uuid;
begin
  perform vault.create_secret('{"client_email":"fixture@example.test","private_key":"Fixture-Key-0001"}', 'integ_' || p_provider);
  insert into public.integration_connections (provider, secret_ref, connected_at) values (p_provider::public.provider, 'integ_' || p_provider, now()) returning id into c;
  return public.sync_start(c, (select job from private.sync_jobs() where provider = p_provider));
end $$;
create temp table run on commit drop as select p as provider, pg_temp.connect(p) as r from unnest('{search_console,ga4}'::text[]) p;
select is(string_agg(r ->> 'state', ' '), 'started started', 'both connections run at the same time') from run;
select is(pg_temp.write('search_console'), 6, 'Search Console: 4 days and 2 positions written');
select is(pg_temp.days(), '18 40 1000 8.12 - - | 19 42 1100 7.90 - - | 21 55 1200 6.50 - - | 22 0 12 21.00 - -',
  'its own columns; the 20th has no row, and what Google Analytics fills is empty, not 0');
select is(pg_temp.write('ga4'), 3, 'Google Analytics: 3 days');
select is(pg_temp.days(), '18 40 1000 8.12 - - | 19 42 1100 7.90 - - | 21 55 1200 6.50 61 2 | 22 0 12 21.00 58 1.5 | 23 - - - 70 0',
  'both sources share a day''s row and leave each other''s columns alone');
select is((select string_agg(concat_ws(' ', keyword, coalesce(current_position::text, '-'), coalesce(last_checked_on::text, '-')), ' | ' order by keyword)
           from public.seo_keywords where site_id = (pg_temp.site(1)).id),
  'assam tea 2.96 2026-12-22 | never seen - - | old word - - | tea (loose) 1kg 11.40 2026-12-22', 'positions with the last day they are for');
select is((select string_agg(public.sync_finish((r ->> 'run_id')::uuid, 'ok', '{"rows_in":6,"rows_upserted":6,"rows_failed":0,"targets_total":1,"targets_failed":0}', null, null, null, null, '{}', true, now())::text, ' ') from run),
  'true true', 'the runs finish');

-- =====================================================================================================
-- C. Again
-- =====================================================================================================
update public.seo_keywords set target_position = 3, priority = true where keyword = 'assam tea' and site_id = (pg_temp.site(1)).id;
create temp table audits on commit drop as select count(*) as n from public.audit_log;
select is(pg_temp.write('search_console') || ' ' || pg_temp.write('ga4'), '0 0', 'the same rows again: nothing written, nothing doubled');
select is((select count(*) from public.audit_log), (select n from audits), 'and nothing in the audit log');
select is((select concat_ws(' ', target_position, priority, active) from public.seo_keywords where keyword = 'assam tea' and site_id = (pg_temp.site(1)).id), '3 t t',
  'what the team entered on a keyword stays');
select throws_ok($$ select public.seo_sync_write((pg_temp.site(1)).id, 'meta', 'x', 'example-tea.test', '[]') $$, '22023', null, 'only the two SEO sources');
select throws_ok($$ select public.seo_sync_write((pg_temp.site(1)).id, 'ga4', '300000001', 'example-tea.test', (select jsonb_agg('{}'::jsonb) from generate_series(1, 501))) $$, '22023', null, 'at most 500 rows');

-- =====================================================================================================
-- D. A site's health
-- =====================================================================================================
select is(pg_temp.done('ga4', 'http_403'), 'request_sent f - f http_403', 'refused before the first read: access is still awaited');
select is(pg_temp.done('search_console') || ' > ' || pg_temp.done('ga4'), 'request_sent t - f http_403 > connected t - t -', 'connected once both were read');
select ok((pg_temp.site(1)).gsc_synced_at <= now(), 'never read up to a time that has not come');
select is(pg_temp.done('search_console', 'http_403') || ' > ' || pg_temp.done('search_console', 'a brand''s name') || ' > ' || pg_temp.done('search_console'),
  'access_removed t http_403 t - > connected t unspecified_error t - > connected t - t -', 'access lost, a passing fault (its text is not kept), and back');
select is((select string_agg(is_new::text || ' ' || awaited, ', ') from public.seo_sync_targets('search_console')), 'false false, true true', 'read once, it is neither new nor awaited any more');
update public.seo_sites set gsc_synced_at = now() - interval '91 days' where id = (pg_temp.site(1)).id;
select is((select concat_ws(' ', is_new, awaited) from public.seo_sync_targets('search_console') where domain = 'example-tea.test'), 't f',
  'not read for more than 90 days: all the history again, and a failure is a failure');
update public.seo_sites set gsc_synced_at = now() where id = (pg_temp.site(1)).id;

-- The check holds the site until the writing is done, so nobody gives it another property in between. An empty list
-- writes no day (whose reference to the site would lock it too).
insert into public.seo_sites (id, brand_id, domain, ga4_property_id)
select '5e000000-0000-4000-8000-000000000004', id, 'example-lamps.test', '300000004' from public.brands order by id limit 1;
create function pg_temp.locked() returns boolean language sql volatile as $$
  select xmax::text <> '0' from public.seo_sites where id = '5e000000-0000-4000-8000-000000000004';
$$;
select is(pg_temp.locked(), false, 'control: a new site is not locked');
select is(public.seo_sync_write('5e000000-0000-4000-8000-000000000004', 'ga4', '300000004', 'example-lamps.test', '[]'), 0, 'an empty page writes nothing');
select is(pg_temp.locked(), true, 'and the site was locked while it did');
update public.seo_sites set ga4_property_id = null where id = '5e000000-0000-4000-8000-000000000004';

-- A keyword that is not found any more. The last search day is 3 days ago.
insert into public.seo_metrics_daily (site_id, date, clicks, impressions, avg_position) values ((pg_temp.site(1)).id, work.local_date(now()) - 3, 1, 10, 5)
on conflict (site_id, date) do update set clicks = 1, impressions = 10, avg_position = 5;
create function pg_temp.seen(p_days_ago int) returns text language plpgsql as $$
begin
  update public.seo_keywords set current_position = 3, last_checked_on = work.local_date(now()) - p_days_ago
  where site_id = (pg_temp.site(1)).id and keyword = 'assam tea';
  perform pg_temp.done('search_console');
  return (select concat_ws(' ', coalesce(current_position::text, 'none'), last_checked_on = work.local_date(now()) - p_days_ago)
          from public.seo_keywords where site_id = (pg_temp.site(1)).id and keyword = 'assam tea');
end $$;
select is(pg_temp.seen(10), '3.00 t', 'found a week before the last search day: the position holds');
select is(pg_temp.seen(11), 'none t', 'longer ago: no position, and the day it was last found stays');
update public.seo_metrics_daily set clicks = null where site_id = (pg_temp.site(1)).id and date > work.local_date(now()) - 30;
select is(pg_temp.seen(200), 'none t', 'also when the whole website is not found any more');
update public.seo_keywords set current_position = 3, last_checked_on = work.local_date(now()) - 200 where site_id = (pg_temp.site(1)).id and keyword = 'assam tea';
select is(pg_temp.done('search_console', 'http_403') || (select ' ' || current_position from public.seo_keywords where site_id = (pg_temp.site(1)).id and keyword = 'assam tea'),
  'access_removed t http_403 t - 3.00', 'a read that failed says nothing about a keyword');
select is(pg_temp.done('search_console'), 'connected t - t -', 'control');
delete from public.seo_metrics_daily where site_id = (pg_temp.site(1)).id;
select is(pg_temp.write('search_console') > 0 and pg_temp.write('ga4') > 0, true, 'the days are back');

-- Another property while a run reads the old one.
update public.seo_sites set gsc_property = 'https://www.example-tea.test/' where id = (pg_temp.site(1)).id;
select is(concat_ws(' ', s.connection_status, s.gsc_synced_at is null, pg_temp.write('search_console', 'sc-domain:example-tea.test'),
                    pg_temp.done('search_console', null, 'sc-domain:example-tea.test')),
  'request_sent t 0 request_sent f - t -', 'the old property''s answers are not written on the new one') from pg_temp.site(1) s;
select is(pg_temp.days(), '18 - - - - - | 19 - - - - - | 21 - - - 61 2 | 22 - - - 58 1.5 | 23 - - - 70 0', 'and its earlier numbers are emptied; the other source''s stay');
select is((select count(*)::int from public.seo_keywords where site_id = (pg_temp.site(1)).id and num_nonnulls(current_position, last_checked_on) > 0), 0, 'its positions too');
select is(public.seo_sync_write((pg_temp.site(1)).id, 'ga4', '300000001', 'example-coffee.test', (select rows from sent where provider = 'ga4')), 0,
  'nor when the website itself was changed meanwhile');

-- =====================================================================================================
-- E. Late data
-- =====================================================================================================
select is((select string_agg(s.provider || ' ' || s.job, ', ' order by s.provider) from private.stale_sources(now() + interval '31 hours') s where s.provider in ('ga4', 'search_console')),
  'ga4 ga4.organic.daily, search_console gsc.search.daily', 'both are late 30 hours after the last good sync (integration_stale)');

select * from finish();
rollback;

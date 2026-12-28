-- P3-T01: integration_stale (20261225111000_09_alert_rules_platform). Hourly sources late after 3 hours, daily
-- after 30, once each, cleared by a sync; the Portal Admin first, the Digital Marketing Head for ads data.
-- T is Monday 2 Feb 2037 10:00 IST (Vault stamps a stored token itself, so T must lie after it). The registry entries are this test's own.
begin;
select plan(39);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.t(h numeric) returns timestamptz language sql immutable as $$
  select '2037-02-02 10:00+05:30'::timestamptz + h * interval '1 hour';
$$;
create function pg_temp.run(h numeric) returns jsonb language sql as $$ select alerts.run('all', pg_temp.t(h), 'integration_stale'); $$;
create function pg_temp.live(k text) returns public.alerts language sql stable as $$
  select * from public.alerts where dedupe_key = 'integration_stale:' || k and state in ('open', 'acknowledged', 'snoozed');
$$;
create function pg_temp.told(k text) returns text language sql stable as $$
  select coalesce(string_agg(right(n.recipient_id::text, 2) || ' ' || n.kind, ', ' order by n.created_at, n.kind), '')
  from public.notifications n join public.alerts a on a.id = n.alert_id where a.dedupe_key = 'integration_stale:' || k;
$$;
create function pg_temp.sees(n int, q text) returns bigint language plpgsql as $$
declare
  c bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute q into c;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return c;
end $$;
-- The real social jobs (P3-T05) step aside, so that a provider's lateness here is that of the made-up ones.
create or replace function private.sync_registry_social()
  returns table (job text, function_name text, provider text, cadence text, cron text, token text)
  language sql immutable as $$ select null::text, null::text, null::text, null::text, null::text, null::text where false $$;
-- The real Meta jobs (P3-T02) step aside, so that Meta's lateness here is that of the made-up ones.
create or replace function private.sync_registry_meta()
  returns table (job text, function_name text, provider text, cadence text, cron text, token text)
  language sql immutable as $$ select null::text, null::text, null::text, null::text, null::text, null::text where false $$;
create function private.sync_registry_stale_test()
  returns table (job text, function_name text, provider text, cadence text, cron text, token text)
  language sql immutable as $$
  values ('t.meta.hourly', 'sync-t', 'meta', 'hourly', null::text, 'vault'), ('t.meta.daily', 'sync-t', 'meta', 'daily', null, 'vault'),
         ('t.youtube.daily', 'sync-t', 'youtube', 'daily', null, 'vault') $$;

select is(pg_temp.run(0) ->> 'raised', '0', 'nothing connected: no alert');
insert into public.integration_connections (id, provider, secret_ref, created_at) values
  ('c3020000-0000-4000-8000-000000000001', 'meta', 'integ_meta_test', pg_temp.t(-1000)),
  ('c3020000-0000-4000-8000-000000000002', 'youtube', 'integ_youtube_test', pg_temp.t(-1000)),
  ('c3020000-0000-4000-8000-000000000003', 'google_calendar', null, pg_temp.t(-1000)),
  ('c3020000-0000-4000-8000-000000000004', 'linkedin', 'integ_linkedin_test', pg_temp.t(-1000));
select is(pg_temp.run(0) ->> 'raised', '0', 'set up but never given a token: not connected, not late');
select vault.create_secret('fixture-token-1', 'integ_meta_test');
select vault.create_secret('fixture-token-2', 'integ_youtube_test');

-- Both work at T.
insert into public.sync_runs (provider, job, connection_id, status, started_at, finished_at) values
  ('meta', 't.meta.hourly', 'c3020000-0000-4000-8000-000000000001', 'ok', pg_temp.t(0), pg_temp.t(0)),
  ('meta', 't.meta.daily', 'c3020000-0000-4000-8000-000000000001', 'ok', pg_temp.t(0), pg_temp.t(0)),
  ('youtube', 't.youtube.daily', 'c3020000-0000-4000-8000-000000000002', 'partial', pg_temp.t(0), pg_temp.t(0));
select is(pg_temp.run(3) ->> 'raised', '0', 'exactly 3 hours old: not yet');
select is(alerts.source_stale('meta', pg_temp.t(3)), false, 'source_stale agrees');
insert into public.sync_runs (provider, job, connection_id, status, started_at, finished_at, error) values
  ('meta', 't.meta.hourly', 'c3020000-0000-4000-8000-000000000001', 'failed', pg_temp.t(3), pg_temp.t(3), 'http_503');
select is(pg_temp.run(3.1) ->> 'raised', '1', 'an hourly source over 3 hours: one alert; a failed run does not count as a sync; the daily ones are fine');
select is(alerts.source_stale('meta', pg_temp.t(3.1)), true, 'source_stale: the rules that read Meta data skip now');
select is(array[alerts.source_stale('t.meta.hourly', pg_temp.t(3.1)), alerts.source_stale('t.meta.daily', pg_temp.t(3.1))], '{t,f}', 'and by job: the hourly one is late, a rule that reads the daily one goes on');
select is((select concat_ws(' | ', right(owner_id::text, 2), severity, title, detail, link_path, record_type, brand_id)
           from pg_temp.live('c3020000-0000-4000-8000-000000000001')),
  '14 | high | Data out of date: Meta | Last successful sync 02 Feb 10:00. Figures from it may be old. | /admin/integrations | integration_connection',
  'to the Portal Admin, in plain words, with a link to the page');
select is(pg_temp.told('c3020000-0000-4000-8000-000000000001'), '14 alert_raised', 'who is told');
select is(pg_temp.run(4) ->> 'raised', '0', 'the next run opens no second one');
select is(pg_temp.sees(14, $$ select count(*) from public.alerts where rule_code = 'integration_stale' $$), 1::bigint, 'the Portal Admin sees it');
select is(pg_temp.sees(10, $$ select count(*) from public.alerts where rule_code = 'integration_stale' $$), 0::bigint, 'an employee does not');

-- The Digital Marketing Head after 1 working day (T + 3.1 h is 13:06; the next day, 13:06).
select pg_temp.run(26);
select is((pg_temp.live('c3020000-0000-4000-8000-000000000001:ads')).id, null, 'just under 1 working day: the Digital Marketing Head is not told');
select pg_temp.run(28);
select is((select concat_ws(' | ', right(owner_id::text, 2), title, link_path) from pg_temp.live('c3020000-0000-4000-8000-000000000001:ads')),
  '03 | Data out of date: Meta | /inbox', 'after it: their own alert, for ads data');
select is(pg_temp.sees(3, $$ select count(*) from public.integration_connections $$), 0::bigint, 'who still reads no connection');

-- Daily: 30 hours.
select is((pg_temp.live('c3020000-0000-4000-8000-000000000002')).id, null, 'the daily source at 28 hours: fine');
select pg_temp.run(30.1);
select isnt((pg_temp.live('c3020000-0000-4000-8000-000000000002')).id, null, 'over 30 hours: late');
select pg_temp.run(60);
select is((pg_temp.live('c3020000-0000-4000-8000-000000000002:ads')).id, null, 'YouTube is not ads data: the Digital Marketing Head is never told');

-- It clears itself, for both people.
insert into public.sync_runs (provider, job, connection_id, status, started_at, finished_at) values
  ('meta', 't.meta.hourly', 'c3020000-0000-4000-8000-000000000001', 'ok', pg_temp.t(60), pg_temp.t(60));
select pg_temp.run(60.5);
select isnt((pg_temp.live('c3020000-0000-4000-8000-000000000001')).id, null, 'the hourly job works again but the daily one is late: still open');
insert into public.sync_runs (provider, job, connection_id, status, started_at, finished_at) values
  ('meta', 't.meta.daily', 'c3020000-0000-4000-8000-000000000001', 'partial', pg_temp.t(61), pg_temp.t(61));
select pg_temp.run(61);
select is((select string_agg(distinct state || ' ' || resolution_note, ', ') from public.alerts
           where dedupe_key like 'integration_stale:c3020000-0000-4000-8000-000000000001%'), 'auto_resolved Cleared: the data is up to date and email arrives, or the connection was changed or taken off.', 'both alerts clear when every job works');

-- One ad account that is not being read while the others are.
insert into public.ad_accounts (id, brand_id, platform, external_id, connection_status, last_synced_at, created_at)
select ('c3030000-0000-4000-8000-00000000000' || n)::uuid, (select id from public.brands order by created_at, id limit 1), 'meta', '900000301' || n,
       s::public.connection_status, pg_temp.t(h), pg_temp.t(-1000)
from (values (1, 'connected', 57), (2, 'connected', 60.5), (3, 'access_removed', 1)) x(n, s, h);
select pg_temp.run(61);
select is((pg_temp.live('c3020000-0000-4000-8000-000000000001')).detail, '1 ad account has not been read for more than 3 hours. Figures from it may be old.',
  'a connected account left behind is counted, one without access is not (that is ad_account_disconnected), and no brand is named');
select is(alerts.source_stale('meta', pg_temp.t(61)), false, 'the source as a whole is not late');

-- Connected but never synced; and Google Calendar, whose token is in its function.
update public.integration_connections set created_at = pg_temp.t(59) where provider = 'youtube';
delete from public.sync_runs where provider = 'youtube';
select is((select count(*)::int from private.stale_sources(pg_temp.t(62)) where provider = 'youtube'), 0, 'a connection made 3 hours ago has 30 hours for its first daily sync');
select is((select synced from private.stale_sources(pg_temp.t(90)) where provider = 'youtube'), false, 'then it is late, never having synced');
select is((select count(*)::int from private.stale_sources(pg_temp.t(61)) where provider in ('google_calendar', 'linkedin')), 0, 'Google Calendar never connected, and a provider with no job: nothing');
update public.integration_connections set status = 'connected', last_ok_at = pg_temp.t(50) where provider = 'google_calendar';
select is((select since from private.stale_sources(pg_temp.t(61)) where provider = 'google_calendar'), pg_temp.t(50), 'connected and silent for 3 hours: late');
insert into public.sync_runs (provider, job, status, started_at, finished_at) values ('google_calendar', 'sync-calendar', 'ok', pg_temp.t(60), pg_temp.t(60));
select is((select count(*)::int from private.stale_sources(pg_temp.t(61)) where provider = 'google_calendar'), 0, 'its runs count without a connection id');

-- Set up again after a break, or a moment ago with an account that was connected long before: counted from then.
update public.integration_connections set last_ok_at = pg_temp.t(-1440), connected_at = pg_temp.t(100), created_at = pg_temp.t(-2000) where provider = 'youtube';
insert into public.sync_runs (provider, job, connection_id, status, started_at, finished_at) values
  ('youtube', 't.youtube.daily', 'c3020000-0000-4000-8000-000000000002', 'ok', pg_temp.t(-1440), pg_temp.t(-1440));
update public.integration_connections set connected_at = pg_temp.t(100) where provider = 'meta';
delete from public.sync_runs where provider = 'meta';
select is((select string_agg(provider || ' ' || coalesce(job, 'accounts'), ', ') from private.stale_sources(pg_temp.t(100.1)) where provider in ('meta', 'youtube')), null,
  'connected again after 60 days, or with an old ad account: not late a minute later');
select is((select concat_ws('/', since = pg_temp.t(100), synced) from private.stale_sources(pg_temp.t(131)) where provider = 'youtube'), 't/f',
  'after its full time it is, counted from the new connection');

-- A run that only caught up on older days is not a sync (QA Q-1).
insert into public.sync_runs (provider, job, connection_id, status, started_at, finished_at, up_to_date) values
  ('youtube', 't.youtube.daily', 'c3020000-0000-4000-8000-000000000002', 'partial', pg_temp.t(130), pg_temp.t(130), false);
select is((select since from private.stale_sources(pg_temp.t(131)) where provider = 'youtube'), pg_temp.t(100), 'an account is unread: still late');
update public.sync_runs set up_to_date = true where provider = 'youtube' and started_at = pg_temp.t(130);
select is((select count(*)::int from private.stale_sources(pg_temp.t(131)) where provider = 'youtube'), 0, 'everyone: not late');
-- Good up to when every account was read, not up to when the run ended.
update public.sync_runs set complete_at = pg_temp.t(101) where provider = 'youtube' and started_at = pg_temp.t(130);
select is((select since from private.stale_sources(pg_temp.t(131.1)) where provider = 'youtube'), pg_temp.t(101), 'a long account was begun 30 hours ago: late, although the run has just ended');

-- What the page is told: late, and whether the last run failed.
create function pg_temp.health(p text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'a0000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select concat_ws('/', h.stale_since is not null, h.last_run_failed, h.all_read) into res
  from public.integration_health() h join public.integration_connections c on c.id = h.connection_id where c.provider::text = p;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
delete from public.sync_runs where provider = 'youtube';
update public.integration_connections set last_ok_at = now() - interval '1 hour', connected_at = now() - interval '5 days', created_at = now() - interval '9 days' where provider = 'youtube';
insert into public.sync_runs (provider, job, connection_id, status, started_at, finished_at) values
  ('youtube', 't.youtube.daily', 'c3020000-0000-4000-8000-000000000002', 'ok', now() - interval '2 hours', now() - interval '2 hours');
select is(pg_temp.health('youtube'), 'f/f/t', 'the Business Head reads: in time, and the last run worked');
insert into public.sync_runs (provider, job, connection_id, status, started_at, finished_at, error) values
  ('youtube', 't.youtube.daily', 'c3020000-0000-4000-8000-000000000002', 'failed', now() - interval '1 hour', now() - interval '1 hour', 'http_403');
select is(pg_temp.health('youtube'), 'f/t/t', 'the last run failed: said before the data is late');
delete from public.sync_runs where provider = 'google_calendar';
insert into public.sync_runs (provider, job, status, started_at, finished_at, error) values
  ('google_calendar', 'sync-calendar', 'failed', now(), now(), 'http_403');
select is(pg_temp.health('google_calendar'), 'f/t/t', 'and of Google Calendar, whose runs name no connection');
delete from public.sync_runs where provider = 'youtube';
insert into public.sync_runs (provider, job, connection_id, status, started_at, finished_at, up_to_date) values
  ('youtube', 't.youtube.daily', 'c3020000-0000-4000-8000-000000000002', 'partial', now() - interval '1 hour', now() - interval '1 hour', false);
select is(pg_temp.health('youtube') || ' ' || alerts.source_stale('youtube'), 'f/f/f true', 'never every account read: said at once, and the rules wait, before the data is late');
insert into public.sync_runs (provider, job, connection_id, status, started_at, finished_at, up_to_date, complete_at) values
  ('youtube', 't.youtube.daily', 'c3020000-0000-4000-8000-000000000002', 'ok', now(), now(), true, now());
select is(pg_temp.health('youtube') || ' ' || alerts.source_stale('youtube'), 'f/f/t false', 'every account read: good');
delete from public.sync_runs where provider = 'youtube';

-- The runner's own finish clears the alert at once (sync_finish runs the rule).
update public.integration_connections set last_ok_at = now() - interval '5 days' where provider = 'youtube';
insert into public.sync_runs (id, provider, job, connection_id, secret_ref, status, started_at, lease_until) values
  ('c3040000-0000-4000-8000-000000000001', 'youtube', 't.youtube.daily', 'c3020000-0000-4000-8000-000000000002', 'integ_youtube_test', 'running', now() - interval '4 days', now() + interval '5 minutes');
select alerts.run('all', now(), 'integration_stale');
select isnt((pg_temp.live('c3020000-0000-4000-8000-000000000002')).id, null, 'late before the run ends');
select public.sync_finish('c3040000-0000-4000-8000-000000000001', 'ok', '{}', null, null);
select is((pg_temp.live('c3020000-0000-4000-8000-000000000002')).id, null, 'cleared by the run itself, without waiting for the next cron');

select * from finish();
rollback;

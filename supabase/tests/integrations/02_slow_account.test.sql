-- P3-T01 round 3 (re-check R-1): the runner's own reports, played against the real functions, hour by hour. Six
-- accounts, one with 20 pages of 14 s: the others are read in every run, the slow one ends in the seventh and is
-- begun again. While an account is unread, nothing may say that the data is good.
-- The runs below are what the runner reports: _shared/runner.test.ts compares them with this file, so change both.
-- Columns: hour, status, error, the hour up to which every account was read (null: no news), is there more.
begin;
select plan(9);
update public.people set auth_user_id = id where id = 'a0000000-0000-4000-8000-000000000014';
create temp table runs (hour int, status text, error text, complete_hour int, more boolean) on commit drop;
insert into runs values
-- BEGIN runs
  (0, 'partial', 'time_limit', null, true),
  (1, 'partial', 'time_limit', null, true),
  (2, 'partial', 'time_limit', null, true),
  (3, 'partial', 'time_limit', null, true),
  (4, 'partial', 'time_limit', null, true),
  (5, 'partial', 'time_limit', null, true),
  (6, 'ok', null, 0, false),
  (7, 'partial', 'time_limit', null, true),
  (8, 'partial', 'time_limit', null, true);
-- END runs
create temp table seen (hour int, status text, last_ok numeric, late boolean, all_read boolean, source_stale boolean, alert boolean) on commit drop;
create function private.sync_registry_slow_test()
  returns table (job text, function_name text, provider text, cadence text, cron text, token text)
  language sql immutable as $$ values ('t.slow.hourly', 'sync-t', 'youtube', 'hourly', null::text, 'vault') $$;
select vault.create_secret('Fixture-Slow-Token-0001', 'integ_youtube_slow');
insert into public.integration_connections (id, provider, secret_ref, created_at, connected_at)
values ('c3050000-0000-4000-8000-000000000001', 'youtube', 'integ_youtube_slow', now(), now());

-- One run an hour. now() stands still in a transaction, so before each run everything recorded moves an hour back.
do $$
declare
  r record;
  j jsonb;
  v uuid;
  h interval := interval '1 hour';
begin
  for r in select * from runs order by hour loop
    if r.hour > 0 then
      update public.sync_runs set started_at = started_at - h, finished_at = finished_at - h, complete_at = complete_at - h where provider = 'youtube';
      update public.integration_connections set created_at = created_at - h, connected_at = connected_at - h, last_ok_at = last_ok_at - h where provider = 'youtube';
    end if;
    j := public.sync_start('c3050000-0000-4000-8000-000000000001', 't.slow.hourly');
    v := (j ->> 'run_id')::uuid;
    if v is null or j -> 'resume' ->> 'hour' is distinct from (select (x.hour)::text from runs x where x.hour = r.hour - 1 and x.more) then
      raise exception 'run % did not go on: %', r.hour, j;
    end if;
    if not public.sync_progress(v, '{"rows_in": 6}', jsonb_build_object('hour', r.hour)) then
      raise exception 'run % lost its lock', r.hour;
    end if;
    perform public.sync_finish(v, r.status, '{"rows_in": 6}', r.error, case when r.more then jsonb_build_object('hour', r.hour) end,
                               p_up_to_date => r.complete_hour is not null, p_complete_at => now() - (r.hour - r.complete_hour) * h);
    perform set_config('request.jwt.claims', '{"sub": "a0000000-0000-4000-8000-000000000014", "role": "authenticated"}', true);
    insert into seen
    select r.hour, c.status::text, round(extract(epoch from now() - c.last_ok_at) / 3600, 2), i.stale_since is not null, i.all_read,
           alerts.source_stale('youtube'),
           exists (select 1 from public.alerts a where a.dedupe_key = 'integration_stale:' || c.id and a.state = 'open')
    from public.integration_connections c join public.integration_health() i on i.connection_id = c.id where c.provider = 'youtube';
  end loop;
end $$;

select is((select count(*)::int from seen), 9, 'nine runs');
select is((select string_agg(hour::text, ',' order by hour) from seen where all_read and not late), null, 'the page never has a reason to say Connected');
select is((select string_agg(hour::text, ',' order by hour) from seen where not source_stale), null, 'source_stale: the rules that read this data wait, in every hour');
select is((select string_agg(hour::text, ',' order by hour) from seen where alert), '4,5,6,7,8', 'the alert opens after 3 hours and stays open');
select is((select string_agg(hour || ':' || coalesce(last_ok::text, 'none'), ' ' order by hour) from seen where hour in (5, 6, 7, 8)), '5:none 6:6.00 7:7.00 8:8.00', 'the last good sync is the hour up to which every account was read, not the hour of a run');

select ok((select detail like 'No sync has read every account since %' or detail like 'Last successful sync %' from public.alerts
           where dedupe_key = 'integration_stale:c3050000-0000-4000-8000-000000000001'), 'and it does not say that nothing was read');

-- The slow account is split up, or gets more time: everyone is read in one run, and all of it is good again.
select public.sync_finish((public.sync_start('c3050000-0000-4000-8000-000000000001', 't.slow.hourly') ->> 'run_id')::uuid, 'ok', '{}', null, null,
                          p_up_to_date => true, p_complete_at => now());
select is((select h.stale_since is null and h.all_read from public.integration_health() h
           where h.connection_id = 'c3050000-0000-4000-8000-000000000001'), true, 'everyone read in one run: good');
select is(alerts.source_stale('youtube'), false, 'the rules read it again');
select is((select state::text from public.alerts where dedupe_key = 'integration_stale:c3050000-0000-4000-8000-000000000001'), 'auto_resolved', 'and the alert is closed');

select * from finish();
rollback;

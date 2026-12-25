-- P2-T08: the calendar sync's two RPCs (supabase/functions/sync-calendar calls them as service_role): what a
-- run is handed, what its report may change, and that a change made in the panel wins. Fictional rows and
-- made-up Google ids, inside a rolled-back transaction; no call leaves the database (G-12).
-- People (seed): 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am, 09 tl (reports to dmh),
-- 10 emp (reports to tl), 11 hr, 12 talent (reports to hr), 13 fin, 14 admin.
begin;
select plan(30);
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- One statement as that person, kept: 'ok', or the SQLSTATE and message.
create function pg_temp.act(p uuid, q text) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- One statement as that person, always undone: the row count, or the SQLSTATE.
create function pg_temp.run_as(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    raise exception using errcode = 'XT003', message = n::text;
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- One value read as that person.
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.vals(q text) returns text language sql as $$
  select string_agg(n || ' ' || coalesce(pg_temp.val(pg_temp.p(n), q), 'null'), ' | ' order by n) from generate_series(1, 14) n;
$$;
-- Tomorrow in UTC, at an hour: well inside every window used below.
create function pg_temp.at(h numeric) returns timestamptz language sql stable as $$
  select (date_trunc('day', now() at time zone 'UTC') + interval '1 day' + h * interval '1 hour') at time zone 'UTC';
$$;
grant execute on function pg_temp.at(numeric), pg_temp.p(int) to authenticated;
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

select ok(not has_function_privilege('authenticated', 'public.calendar_work(boolean)', 'execute')
          and not has_function_privilege('authenticated', 'public.calendar_report(jsonb, public.run_status, text)', 'execute')
          and has_function_privilege('service_role', 'public.calendar_work(boolean)', 'execute')
          and has_function_privilege('service_role', 'public.calendar_report(jsonb, public.run_status, text)', 'execute'),
  'the sync RPCs are service_role only');
update public.meetings set status = 'cancelled';
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, agenda) values
  ('27a00000-0000-4000-8000-000000000001', 'internal', 'Plan the week', pg_temp.at(10), pg_temp.at(11), pg_temp.p(8), 'Team notes'),
  ('27a00000-0000-4000-8000-000000000002', 'client_call', 'Client call', pg_temp.at(12), pg_temp.at(13), pg_temp.p(8), 'Team notes'),
  ('27a00000-0000-4000-8000-000000000003', 'internal', 'Never sent', pg_temp.at(14), pg_temp.at(15), pg_temp.p(8), null);
insert into public.meeting_participants (meeting_id, person_id, external_email) values
  ('27a00000-0000-4000-8000-000000000001', pg_temp.p(8), null), ('27a00000-0000-4000-8000-000000000001', pg_temp.p(9), null),
  ('27a00000-0000-4000-8000-000000000002', null, 'guest@client.test');
update public.meetings set status = 'cancelled' where id = '27a00000-0000-4000-8000-000000000003';
create function pg_temp.m(n int) returns public.meetings language sql stable as $$
  select * from public.meetings where id = ('27a00000-0000-4000-8000-00000000000' || n)::uuid;
$$;

-- ---- not connected ---------------------------------------------------------------------------------------
select is(public.calendar_work(false), '{"push": [], "pull": [], "people": []}'::jsonb, 'no credentials: nothing is handed out');
select is((select count(*)::int from public.integration_connections where provider = 'google_calendar'), 0, 'and no connection is invented');
select is(private.calendar_connected(), false, 'not connected');

-- ---- work ------------------------------------------------------------------------------------------------
create temp table w as select public.calendar_work(true) as j;
select is((select array_agg(x ->> 'title' order by x ->> 'title') from w, jsonb_array_elements(j -> 'push') x), array['Client call', 'Plan the week'],
  'the meetings Google has not got; one cancelled before it was ever sent is not');
select is((select x ->> 'agenda' from w, jsonb_array_elements(j -> 'push') x where x ->> 'title' = 'Plan the week'), 'Team notes', 'the agenda goes to colleagues');
select is((select x -> 'agenda' from w, jsonb_array_elements(j -> 'push') x where x ->> 'title' = 'Client call'), 'null'::jsonb, 'but never when a guest is invited');
select is((select x ->> 'organizer_email' from w, jsonb_array_elements(j -> 'push') x where x ->> 'title' = 'Client call'), 'harish.test@kigantoglobal.test', 'on the organiser''s calendar');
select ok((select jsonb_array_length(j -> 'people') >= 14 from w), 'and everyone''s busy times are read');

-- ---- a push ----------------------------------------------------------------------------------------------
select is(public.calendar_report(jsonb_build_array(jsonb_build_object('op', 'push', 'meeting_id', (pg_temp.m(1)).id, 'version', (pg_temp.m(1)).updated_at,
  'ok', true, 'event_id', 'ev1', 'meet_url', 'https://meet.google.com/abc-defg-hij')), 'ok'), 1, 'a push is reported');
select results_eq('select (pg_temp.m(1)).gcal_event_id, (pg_temp.m(1)).meet_url, (pg_temp.m(1)).gcal_synced_at is not null',
  $$ values ('ev1', 'https://meet.google.com/abc-defg-hij', true) $$, 'the event id, Google''s link, and that they match');
select is(private.calendar_connected(), true, 'the first good run marks Google Calendar connected');
select is(public.calendar_report(jsonb_build_array(jsonb_build_object('op', 'push', 'meeting_id', (pg_temp.m(2)).id, 'version', now() - interval '1 hour',
  'ok', true, 'event_id', 'ev2', 'meet_url', 'https://evil.test/meet')), 'ok'), 1, 'a push made from an older version');
select results_eq('select (pg_temp.m(2)).gcal_event_id, (pg_temp.m(2)).meet_url, (pg_temp.m(2)).gcal_synced_at is null',
  $$ values ('ev2', null::text, true) $$, 'the event is remembered, the change still waits, and a link that is not Google Meet''s is dropped');
select is((select public.calendar_report(jsonb_build_array(jsonb_build_object('op', 'push', 'meeting_id', (pg_temp.m(2)).id, 'version', (pg_temp.m(2)).updated_at,
  'ok', false, 'retry', true, 'detail', 'http_503')), 'partial', 'http_503')), 0, 'Google was busy');
select is((pg_temp.m(2)).gcal_error, null, 'then it is tried again, with no error on the meeting');
select is((select public.calendar_report(jsonb_build_array(jsonb_build_object('op', 'push', 'meeting_id', (pg_temp.m(2)).id, 'version', (pg_temp.m(2)).updated_at,
  'ok', false, 'retry', false, 'detail', 'http_400')), 'partial', 'http_400')), 0, 'Google refused it');
select is((pg_temp.m(2)).gcal_error, 'http_400', 'then the meeting says so');
update public.meetings set title = 'Client call, new title' where id = (pg_temp.m(2)).id;
select is((pg_temp.m(2)).gcal_error, null, 'and a change to it clears the error and sends it again');

-- ---- a pull ----------------------------------------------------------------------------------------------
create function pg_temp.pull(v timestamptz, extra jsonb) returns int language sql as $$
  select public.calendar_report(jsonb_build_array(jsonb_build_object('op', 'pull', 'meeting_id', (pg_temp.m(1)).id, 'version', v, 'updated', now() + interval '1 minute') || extra), 'ok');
$$;
select is(pg_temp.pull((pg_temp.m(1)).updated_at - interval '1 second', jsonb_build_object('starts_at', pg_temp.at(16), 'ends_at', pg_temp.at(17))), 0,
  'a time from Google for an older version: the panel''s change wins');
select is(pg_temp.pull((pg_temp.m(1)).updated_at, jsonb_build_object('starts_at', pg_temp.at(16), 'ends_at', pg_temp.at(17),
  'responses', '[{"email": "Isha.test@kigantoglobal.test", "response": "declined"}]'::jsonb)), 1, 'moved in Google');
select results_eq($$ select (pg_temp.m(1)).starts_at, (pg_temp.m(1)).gcal_synced_at is not null,
                      (select response::text from public.meeting_participants where meeting_id = (pg_temp.m(1)).id and person_id = pg_temp.p(9)) $$,
  $$ values (pg_temp.at(16), true, 'declined') $$, 'the new time and the answer are here, and it is not sent back');
select is(pg_temp.pull((pg_temp.m(1)).updated_at, '{"cancelled": true}'), 1, 'cancelled in Google');
select is((pg_temp.m(1)).status, 'cancelled', 'cancelled here, and kept');

-- ---- busy times ------------------------------------------------------------------------------------------
create function pg_temp.busy(blocks jsonb, complete boolean) returns int language sql as $$
  select public.calendar_report(jsonb_build_array(jsonb_build_object('op', 'busy', 'person_id', pg_temp.p(9), 'from', now(), 'to', now() + interval '14 days',
    'complete', complete, 'blocks', blocks)), 'ok');
$$;
select pg_temp.busy(jsonb_build_array(jsonb_build_object('event_id', 'b1', 'starts_at', pg_temp.at(5), 'ends_at', pg_temp.at(6)),
                                      jsonb_build_object('event_id', 'ev2', 'starts_at', pg_temp.at(12), 'ends_at', pg_temp.at(13))), true) as _ \g /dev/null
select is((select array_agg(gcal_event_id) from public.calendar_busy where cleared_at is null), array['b1'], 'the panel''s own event is not a busy time as well');
select pg_temp.busy('[]', false) as _ \g /dev/null
select is((select count(*)::int from public.calendar_busy where cleared_at is null), 1, 'a read that was cut short clears nothing');
select pg_temp.busy('[]', true) as _ \g /dev/null
select is((select count(*)::int from public.calendar_busy where cleared_at is not null), 1, 'gone from the calendar: cleared, not deleted');
select is((select count(*)::int from public.audit_log where table_name = 'calendar_busy'), 0, 'private times are not copied into the audit log');

-- ---- the connection goes down ------------------------------------------------------------------------------
select is((select jsonb_array_length(public.calendar_work(true) -> 'people')), 0, 'just after a full run, a run asked for by a saved meeting only sends');
select public.calendar_report('[]', 'failed', 'token_unauthorized_client') as _ \g /dev/null
select results_eq($$ select status::text, last_error, private.calendar_connected() from public.integration_connections where provider = 'google_calendar' $$,
  $$ values ('disconnected', 'token_unauthorized_client', false) $$, 'a failed run says so, with a short code');

select * from finish();
rollback;

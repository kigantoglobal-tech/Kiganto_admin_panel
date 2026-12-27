-- P2-T08: the calendar sync's two RPCs (supabase/functions/sync-calendar calls them as service_role): what a
-- run is handed, what its report may change, and that a change made in the panel wins. Fictional rows and
-- made-up Google ids, inside a rolled-back transaction; no call leaves the database (G-12).
-- People (seed): 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am, 09 tl (reports to dmh),
-- 10 emp (reports to tl), 11 hr, 12 talent (reports to hr), 13 fin, 14 admin.
begin;
select plan(48);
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
          and not has_function_privilege('authenticated', 'public.calendar_report(jsonb)', 'execute')
          and has_function_privilege('service_role', 'public.calendar_work(boolean)', 'execute')
          and has_function_privilege('service_role', 'public.calendar_report(jsonb)', 'execute')
          and not has_function_privilege('authenticated', 'public.calendar_finish(public.run_status, text, boolean, int, int)', 'execute')
          and has_function_privilege('service_role', 'public.calendar_finish(public.run_status, text, boolean, int, int)', 'execute'),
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
-- One result reported: how many were applied.
create function pg_temp.rep(r jsonb) returns int language sql as $$ select (public.calendar_report(jsonb_build_array(r)) ->> 'done')::int $$;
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
update public.people set auth_user_id = null where id = pg_temp.p(9);
update public.people set work_email = 'someone.else@elsewhere.test' where id = pg_temp.p(8);
select is((select jsonb_path_query_array(j, '$.people[*].person_id') ?| array[pg_temp.p(8)::text, pg_temp.p(9)::text] from (select public.calendar_work(true) as j) x), false,
  'but not of someone who never signed in, or whose address is not a company one');
select is((select jsonb_array_length(public.calendar_work(true) -> 'push')), 0, 'nor is anything written to such an organiser''s calendar');
update public.people set auth_user_id = id, work_email = case id when pg_temp.p(8) then 'harish.test@kigantoglobal.test' else work_email::text end where id in (pg_temp.p(8), pg_temp.p(9));

-- ---- a push ----------------------------------------------------------------------------------------------
select is(pg_temp.rep(jsonb_build_object('op', 'push', 'meeting_id', (pg_temp.m(1)).id, 'version', (pg_temp.m(1)).updated_at,
  'ok', true, 'event_id', 'ev1', 'meet_url', 'https://meet.google.com/abc-defg-hij')), 1, 'a push is reported');
select results_eq('select (pg_temp.m(1)).gcal_event_id, (pg_temp.m(1)).meet_url, (pg_temp.m(1)).gcal_synced_at is not null',
  $$ values ('ev1', 'https://meet.google.com/abc-defg-hij', true) $$, 'the event id, Google''s link, and that they match');
select public.calendar_finish('ok', null, false, 1, 1) as _ \g /dev/null
select is(private.calendar_connected(), true, 'the first good run marks Google Calendar connected');
select is(pg_temp.rep(jsonb_build_object('op', 'push', 'meeting_id', (pg_temp.m(2)).id, 'version', now() - interval '1 hour',
  'ok', true, 'event_id', 'ev2', 'meet_url', 'https://evil.test/meet')), 1, 'a push made from an older version');
select results_eq('select (pg_temp.m(2)).gcal_event_id, (pg_temp.m(2)).meet_url, (pg_temp.m(2)).gcal_synced_at is null',
  $$ values ('ev2', null::text, true) $$, 'the event is remembered, the change still waits, and a link that is not Google Meet''s is dropped');
select is(pg_temp.rep(jsonb_build_object('op', 'push', 'meeting_id', (pg_temp.m(2)).id, 'version', (pg_temp.m(2)).updated_at,
  'ok', false, 'retry', true, 'detail', 'http_503')), 0, 'Google was busy');
select is((pg_temp.m(2)).gcal_error, null, 'then it is tried again, with no error on the meeting');
select is(pg_temp.rep(jsonb_build_object('op', 'push', 'meeting_id', (pg_temp.m(2)).id, 'version', (pg_temp.m(2)).updated_at,
  'ok', false, 'retry', false, 'detail', 'http_400')), 0, 'Google refused it');
select is((pg_temp.m(2)).gcal_error, 'http_400', 'then the meeting says so');
update public.meetings set title = 'Client call, new title' where id = (pg_temp.m(2)).id;
select is((pg_temp.m(2)).gcal_error, null, 'and a change to it clears the error and sends it again');

-- One bad item in the middle: the others are stored, and the bad push is not sent again and again (security M-2).
create temp table bad as select public.calendar_report(jsonb_build_array(
  jsonb_build_object('op', 'busy', 'person_id', pg_temp.p(10), 'from', now(), 'to', now(), 'blocks', '[{"event_id": "far", "starts_at": "+010000-01-01T00:00:00Z", "ends_at": "+010000-01-02T00:00:00Z"}]'::jsonb),
  jsonb_build_object('op', 'push', 'meeting_id', (pg_temp.m(2)).id, 'version', 'not a time', 'ok', true, 'event_id', 'ev2'),
  jsonb_build_object('op', 'busy', 'person_id', pg_temp.p(10), 'from', now(), 'to', now(), 'blocks', jsonb_build_array(jsonb_build_object('event_id', 'good', 'starts_at', pg_temp.at(1), 'ends_at', pg_temp.at(2)))))) as j;
select is((select j - 'error' from bad), '{"done": 1, "failed": 2}'::jsonb, 'an item that fails is skipped and counted');
select matches((select j ->> 'error' from bad), '^report_[0-9a-z]{5}$', 'with a short code');
select is((select array_agg(gcal_event_id) from public.calendar_busy), array['good'], 'the item after it is stored');
select is((pg_temp.m(2)).gcal_error, 'report_failed', 'a push that could not be stored waits for a change, so its guests are not emailed every run');
update public.meetings set title = 'Client call, edited during the run' where id = (pg_temp.m(2)).id;
select public.calendar_report(jsonb_build_array(jsonb_build_object('op', 'push', 'meeting_id', (pg_temp.m(2)).id, 'version', (pg_temp.m(2)).updated_at - interval '1 second',
  'ok', true, 'event_id', 'ev2', 'updated', 'not a time'))) as _ \g /dev/null
select is((pg_temp.m(2)).gcal_error, null, 'but an edit saved during that run is still sent');
select public.calendar_report(jsonb_build_array(jsonb_build_object('op', 'push', 'meeting_id', (pg_temp.m(2)).id, 'version', (pg_temp.m(2)).updated_at,
  'ok', true, 'event_id', 'ev2', 'updated', 'not a time'))) as _ \g /dev/null
select is((pg_temp.m(2)).gcal_error, 'report_failed', 'without an edit, it waits');
update public.calendar_busy set cleared_at = now();

-- ---- a pull ----------------------------------------------------------------------------------------------
create function pg_temp.pull(v timestamptz, extra jsonb) returns int language sql as $$
  select pg_temp.rep(jsonb_build_object('op', 'pull', 'meeting_id', (pg_temp.m(1)).id, 'version', v, 'updated', now() + interval '1 minute') || extra);
$$;
select is(pg_temp.pull((pg_temp.m(1)).updated_at - interval '1 second', jsonb_build_object('starts_at', pg_temp.at(16), 'ends_at', pg_temp.at(17))), 0,
  'a time from Google for an older version: the panel''s change wins');
select is(pg_temp.pull((pg_temp.m(1)).updated_at, jsonb_build_object('starts_at', pg_temp.at(16), 'ends_at', pg_temp.at(17),
  'responses', '[{"email": "Isha.test@kigantoglobal.test", "response": "declined"}]'::jsonb)), 1, 'moved in Google');
select results_eq($$ select (pg_temp.m(1)).starts_at, (pg_temp.m(1)).gcal_synced_at is not null,
                      (select response::text from public.meeting_participants where meeting_id = (pg_temp.m(1)).id and person_id = pg_temp.p(9)) $$,
  $$ values (pg_temp.at(16), true, 'declined') $$, 'the new time and the answer are here, and it is not sent back');
-- Whose answer counts. Isha (9) and Harish (8) are on it; every answer below comes from Google.
create function pg_temp.answer(n int, given text, at timestamptz, was text default null, op text default 'pull') returns text language sql as $$
  select pg_temp.rep(jsonb_strip_nulls(jsonb_build_object('op', op, 'ok', true, 'meeting_id', (pg_temp.m(1)).id, 'version', (pg_temp.m(1)).updated_at, 'updated', at,
    'responses', jsonb_build_array(jsonb_build_object('email', (select work_email from public.people where id = pg_temp.p(n)), 'response', given, 'was', was)))));
  select response || '/' || gcal_response from public.meeting_participants where meeting_id = (pg_temp.m(1)).id and person_id = pg_temp.p(n);
$$;
select is(pg_temp.act(pg_temp.p(9), $q$ select public.meeting_respond('27a00000-0000-4000-8000-000000000001', 'accepted') $q$), 'ok', 'Isha now accepts in the panel');
select is(pg_temp.answer(9, 'declined', now() + interval '1 hour'), 'accepted/declined', 'the old answer in Google does not undo it, however late the event was touched');
select is(pg_temp.answer(9, 'tentative', now() - interval '1 hour'), 'accepted/tentative', 'both changed: an older answer in Google loses');
select is(pg_temp.answer(9, 'declined', now() + interval '1 hour'), 'declined/declined', 'and a later one wins');
select is(pg_temp.answer(9, 'needs_action', now() + interval '1 hour'), 'declined/needs_action', 'Google never takes an answer away');
select is(pg_temp.answer(8, 'accepted', now(), 'tentative', 'push'), 'needs_action/accepted', 'a push does not replace an answer that was given after it was made');
select is(pg_temp.rep(jsonb_build_object('op', 'pull', 'ok', false, 'retry', false, 'detail', 'http_404', 'meeting_id', (pg_temp.m(1)).id, 'version', (pg_temp.m(1)).updated_at)), 0, 'the event is gone from Google');
select is((select jsonb_array_length(public.calendar_work(true) -> 'pull') || ' ' || (pg_temp.m(1)).gcal_error), '0 http_404', 'the meeting says so, and is not read again every run');
update public.meetings set gcal_error = null where id = (pg_temp.m(1)).id;
select is(pg_temp.pull((pg_temp.m(1)).updated_at, '{"cancelled": true}'), 1, 'cancelled in Google');
select is((pg_temp.m(1)).status, 'cancelled', 'cancelled here, and kept');

-- ---- busy times ------------------------------------------------------------------------------------------
create function pg_temp.busy(blocks jsonb, complete boolean) returns int language sql as $$
  select pg_temp.rep(jsonb_build_object('op', 'busy', 'person_id', pg_temp.p(9), 'from', now(), 'to', now() + interval '14 days',
    'complete', complete, 'blocks', blocks));
$$;
select pg_temp.busy(jsonb_build_array(jsonb_build_object('event_id', 'b1', 'starts_at', pg_temp.at(5), 'ends_at', pg_temp.at(6)),
                                      jsonb_build_object('event_id', 'ev2', 'starts_at', pg_temp.at(12), 'ends_at', pg_temp.at(13))), true) as _ \g /dev/null
select is((select array_agg(gcal_event_id) from public.calendar_busy where cleared_at is null), array['b1'], 'the panel''s own event is not a busy time as well');
select pg_temp.busy('[]', false) as _ \g /dev/null
select is((select count(*)::int from public.calendar_busy where cleared_at is null), 1, 'a read that was cut short clears nothing');
select pg_temp.busy('[]', true) as _ \g /dev/null
select is((select count(*)::int from public.calendar_busy where cleared_at is not null and person_id = pg_temp.p(9)), 1, 'gone from the calendar: cleared, not deleted');
select is((select count(*)::int from public.audit_log where table_name = 'calendar_busy'), 0, 'private times are not copied into the audit log');

-- ---- a burst of saves asks for one run (security L-6) --------------------------------------------------------
select setval('private.calendar_asked_at', floor(extract(epoch from clock_timestamp()))::bigint - 2) as asked \gset
select private.ask_calendar_sync() as _ \g /dev/null
select is((select last_value from private.calendar_asked_at), :asked::bigint, 'asked 2 seconds ago: not asked again');
select setval('private.calendar_asked_at', floor(extract(epoch from clock_timestamp()))::bigint - 60) as asked \gset
select private.ask_calendar_sync() as _ \g /dev/null
select ok((select last_value from private.calendar_asked_at) >= :asked + 60, 'a minute ago: asked');

-- ---- the connection goes down ------------------------------------------------------------------------------
select public.calendar_finish('ok', null, true, 1, 1) as _ \g /dev/null
select is((select jsonb_array_length(public.calendar_work(true) -> 'people')), 0, 'just after a full run, a run asked for by a saved meeting only sends');
select public.calendar_finish('failed', 'token_unauthorized_client', true) as _ \g /dev/null
select results_eq($$ select status::text, last_error, private.calendar_connected() from public.integration_connections where provider = 'google_calendar' $$,
  $$ values ('disconnected', 'token_unauthorized_client', false) $$, 'a failed run says so, with a short code');

select * from finish();
rollback;

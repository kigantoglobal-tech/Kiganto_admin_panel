-- P2-T08: the meeting_conflict alert (docs/02 F16, spec): the person and both organisers, each on a meeting
-- they can see; it clears when a meeting moves or the person declines. Fictional rows, rolled back.
-- People (seed): 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am, 09 tl (reports to dmh),
-- 10 emp (reports to tl), 11 hr, 12 talent (reports to hr), 13 fin, 14 admin.
begin;
select plan(21);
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

update public.meetings set status = 'cancelled';
-- Talent (12) is in HR's private interview and in a client call the Account Manager (8) booked later.
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, created_at) values
  ('27a00000-0000-4000-8000-000000000001', 'interview', 'Private candidate talk', pg_temp.at(10), pg_temp.at(11), pg_temp.p(11), now() - interval '1 hour'),
  ('27a00000-0000-4000-8000-000000000002', 'client_call', 'Secret client pitch', pg_temp.at(10.5), pg_temp.at(12), pg_temp.p(8), now());
insert into public.meeting_participants (id, meeting_id, person_id) values
  ('27b00000-0000-4000-8000-000000000001', '27a00000-0000-4000-8000-000000000001', pg_temp.p(12)),
  ('27b00000-0000-4000-8000-000000000002', '27a00000-0000-4000-8000-000000000002', pg_temp.p(12));
create temp view hits as select * from alerts.rule_meeting_conflict(now());

select results_eq('select owner_id, record_id from hits order by owner_id',
  $$ values (pg_temp.p(8), '27a00000-0000-4000-8000-000000000002'::uuid), (pg_temp.p(11), '27a00000-0000-4000-8000-000000000001'::uuid),
            (pg_temp.p(12), '27a00000-0000-4000-8000-000000000002'::uuid) $$,
  'the person and both organisers, each organiser on their own meeting');
select is((select count(*)::int from hits where title || detail ~* 'candidate|secret|pitch|interview'), 0, 'no alert names the other meeting');
select is((select count(*)::int from hits h, public.meetings m where position(m.id::text in h.dedupe_key) > 0), 0, 'nor does its key carry the id of one');
select alerts.run('15m', now(), 'meeting_conflict') as _ \g /dev/null
select is((select count(*)::int from public.alerts where rule_code = 'meeting_conflict' and state = 'open'), 3, 'the engine opens the three');
select is((select array_agg(distinct severity::text) from public.alerts where rule_code = 'meeting_conflict'), array['high'], 'high, as the spec says');
select is((select array_agg(recipient_id order by recipient_id) from public.notifications where kind = 'meeting_conflict' and record_type = 'meeting'),
  array[pg_temp.p(8), pg_temp.p(11), pg_temp.p(12)], 'and each is told once');
select is(pg_temp.val(pg_temp.p(8), $q$ select count(*) from public.alerts where rule_code = 'meeting_conflict' $q$), '2', 'the Account Manager sees the two alerts on their own client call');
select is(pg_temp.val(pg_temp.p(8), $q$ select count(*) from public.alerts where rule_code = 'meeting_conflict' and record_id = '27a00000-0000-4000-8000-000000000001' $q$),
  '0', 'and none on HR''s interview');
select is(pg_temp.val(pg_temp.p(10), $q$ select count(*) from public.alerts where rule_code = 'meeting_conflict' $q$), '0', 'someone not involved sees none');

-- What is no clash.
update public.meetings set starts_at = pg_temp.at(11) where id = '27a00000-0000-4000-8000-000000000002';
select is((select count(*)::int from hits), 0, 'one ends when the other starts: no clash');
update public.meetings set starts_at = pg_temp.at(10.5), status = 'cancelled' where id = '27a00000-0000-4000-8000-000000000002';
select is((select count(*)::int from hits), 0, 'a cancelled meeting clashes with nothing');
update public.meetings set status = 'scheduled' where id = '27a00000-0000-4000-8000-000000000002';

-- Escalation: the Head of Sales, for a client call only, after a working day.
select is((select count(*)::int from alerts.rule_meeting_conflict(now()) where owner_id = pg_temp.p(5)), 0, 'the Head of Sales is not told at once');
update public.meetings set starts_at = starts_at + interval '20 days', ends_at = ends_at + interval '20 days' where id::text like '27a0%';
select is((select count(*)::int from alerts.rule_meeting_conflict(now() + interval '10 days') where owner_id = pg_temp.p(5)), 1, 'but is, when a client call still clashes after a working day');
update public.meetings set kind = 'internal' where id = '27a00000-0000-4000-8000-000000000002';
select is((select count(*)::int from alerts.rule_meeting_conflict(now() + interval '10 days') where owner_id = pg_temp.p(5)), 0, 'and never for another kind of meeting');

-- What clears it.
update public.meeting_participants set response = 'declined' where id = '27b00000-0000-4000-8000-000000000002';
select is((select count(*)::int from hits), 0, 'declining one ends the conflict');
select alerts.run('15m', now(), 'meeting_conflict') as _ \g /dev/null
select is((select count(*)::int from public.alerts where rule_code = 'meeting_conflict' and state in ('open', 'acknowledged', 'snoozed')), 0, 'and the engine clears the alerts');
update public.meeting_participants set response = 'accepted', required = false where id = '27b00000-0000-4000-8000-000000000002';
select is((select count(*)::int from hits), 0, 'an optional participant is not in conflict');
update public.meeting_participants set required = true, removed_at = now() where id = '27b00000-0000-4000-8000-000000000002';
select is((select count(*)::int from hits), 0, 'nor one taken off the meeting');

-- A time from Google Calendar.
insert into public.calendar_busy (person_id, gcal_event_id, starts_at, ends_at)
  select pg_temp.p(12), 'fixture' || n, m.starts_at, m.ends_at from public.meetings m, generate_series(1, 2) n where m.id = '27a00000-0000-4000-8000-000000000001';
select results_eq('select owner_id, record_id from hits order by owner_id',
  $$ values (pg_temp.p(11), '27a00000-0000-4000-8000-000000000001'::uuid), (pg_temp.p(12), '27a00000-0000-4000-8000-000000000001'::uuid) $$,
  'a meeting over a Google Calendar time: the person and the organiser, once however many times overlap');
select is((select count(*)::int from hits where dedupe_key !~ '^meeting_conflict:[0-9a-f]{32}(:org:[0-9a-f-]{36})?$'), 0, 'and nothing in the key says it was a private time');
update public.calendar_busy set cleared_at = now();
select is((select count(*)::int from hits), 0, 'and it ends when the time is free again');

select * from finish();
rollback;

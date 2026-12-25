-- P2-T08: meetings (docs/02 F16): who is busy and what that gives away, booking with the clash shown before
-- saving, the organiser's and participants' rights, and what Google-only columns refuse. Fictional rows,
-- inside a rolled-back transaction.
-- People (seed): 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am, 09 tl (reports to dmh),
-- 10 emp (reports to tl), 11 hr, 12 talent (reports to hr), 13 fin, 14 admin.
begin;
select plan(71);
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

-- HR (11) meets Talent (12) from 10:00 to 11:00 about something private.
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id) values
  ('27a00000-0000-4000-8000-000000000001', 'interview', 'Private candidate talk', pg_temp.at(10), pg_temp.at(11), pg_temp.p(11));
insert into public.meeting_participants (id, meeting_id, person_id) values
  ('27b00000-0000-4000-8000-000000000001', '27a00000-0000-4000-8000-000000000001', pg_temp.p(11)),
  ('27b00000-0000-4000-8000-000000000002', '27a00000-0000-4000-8000-000000000001', pg_temp.p(12));

-- ---- the conflict check's privacy ------------------------------------------------------------------------
create temp table ask (q text);
grant select on ask to authenticated;
insert into ask values ($q$ from public.meeting_conflicts(pg_temp.at(10.5), pg_temp.at(12), array[pg_temp.p(12)]) $q$);
select is(pg_temp.vals((select 'select count(*)' || q from ask)),
  (select string_agg(n || ' 1', ' | ' order by n) from generate_series(1, 14) n),
  'every person learns that Talent is busy');
select is(pg_temp.vals((select 'select max(title)' || q from ask)),
  (select string_agg(n || case when n in (1, 2, 11, 12) then ' Private candidate talk' else ' null' end, ' | ' order by n) from generate_series(1, 14) n),
  'the title: only the Founder, the Business Head, the organiser and the participant; null for everyone else');
select is(pg_temp.vals((select 'select count(meeting_id)' || q from ask)),
  (select string_agg(n || case when n in (1, 2, 11, 12) then ' 1' else ' 0' end, ' | ' order by n) from generate_series(1, 14) n),
  'nor the id of the meeting');
select is(pg_temp.val(pg_temp.p(8), (select 'select row(person_id, busy_from, busy_to)::text' || q from ask)),
  row(pg_temp.p(12), pg_temp.at(10.5), pg_temp.at(11))::text, 'the time is given, cut to the window asked about');
select is(pg_temp.val(pg_temp.p(12), (select 'select row(person_id, busy_from, busy_to)::text' || q from ask)),
  row(pg_temp.p(12), pg_temp.at(10), pg_temp.at(11))::text, 'someone who may see the meeting gets its own times');
select is(pg_temp.val(pg_temp.p(8), $q$ select count(*) from public.meeting_conflicts(pg_temp.at(10), pg_temp.at(11), array[pg_temp.p(12)], '27a00000-0000-4000-8000-000000000001') $q$),
  '1', 'naming another person''s meeting as the one to leave out changes nothing (no probing who is in it)');
select is(pg_temp.val(pg_temp.p(11), $q$ select count(*) from public.meeting_conflicts(pg_temp.at(10), pg_temp.at(11), array[pg_temp.p(12)], '27a00000-0000-4000-8000-000000000001') $q$),
  '0', 'its organiser leaves it out while editing it');
select is((select string_agg(pg_temp.val(pg_temp.p(n), $q$ select count(*) from public.meeting_conflicts(pg_temp.at(11), pg_temp.at(12), array[pg_temp.p(12)]) $q$), ' ') from unnest(array[8, 12]) n),
  '0 0', 'a meeting that ends when the next starts is no conflict, for either reader');
select is((select string_agg(pg_temp.val(pg_temp.p(n), $q$ select count(*) from public.meeting_conflicts(pg_temp.at(9), pg_temp.at(10), array[pg_temp.p(12)]) $q$), ' ') from unnest(array[8, 12]) n),
  '0 0', 'nor one that starts when this one ends');
select is(pg_temp.val(pg_temp.p(8), $q$ select 1 from public.meeting_conflicts(pg_temp.at(10), pg_temp.at(300), array[pg_temp.p(12)]) $q$),
  '22023', 'a window longer than 7 days is refused');
select is(pg_temp.val(pg_temp.p(8), $q$ select 1 from public.meeting_conflicts(pg_temp.at(10), pg_temp.at(11), array(select gen_random_uuid() from generate_series(1, 51))) $q$),
  '22023', 'more than 50 people is refused');
select is(pg_temp.val(gen_random_uuid(), $q$ select 1 from public.meeting_conflicts(pg_temp.at(10), pg_temp.at(11), array[pg_temp.p(12)]) $q$),
  '42501', 'a login that is no person in the panel is refused');
select ok(not has_function_privilege('anon', 'public.meeting_conflicts(timestamptz, timestamptz, uuid[], uuid)', 'execute')
          and not has_function_privilege('anon', 'public.save_meeting(uuid, jsonb, jsonb, text[], text, jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.meeting_respond(uuid, public.rsvp)', 'execute')
          and not has_function_privilege('anon', 'public.calendar_status()', 'execute'), 'anon runs none of them');

-- A time read from Google Calendar: busy, without a title, for everyone; the row itself only for its person.
insert into public.calendar_busy (person_id, gcal_event_id, starts_at, ends_at) values
  (pg_temp.p(12), 'fixture1', pg_temp.at(14), pg_temp.at(15)), (pg_temp.p(13), 'fixture2', pg_temp.at(14), pg_temp.at(15));
select is(pg_temp.vals($q$ select string_agg(coalesce(title, 'busy'), ',') from public.meeting_conflicts(pg_temp.at(14), pg_temp.at(15), array[pg_temp.p(12)]) $q$),
  (select string_agg(n || ' busy', ' | ' order by n) from generate_series(1, 14) n), 'a Google Calendar time is only ever busy');
select is(pg_temp.vals('select count(*) from public.calendar_busy'),
  (select string_agg(n || case when n in (12, 13) then ' 1' else ' 0' end, ' | ' order by n) from generate_series(1, 14) n),
  'calendar_busy: each person reads their own rows only, whatever their role');
select is(pg_temp.run_as(pg_temp.p(12), $q$ insert into public.calendar_busy (person_id, gcal_event_id, starts_at, ends_at) values (pg_temp.p(12), 'x', now(), now()) $q$),
  '42501', 'and nobody writes them');
update public.calendar_busy set cleared_at = now();

-- What a hidden time gives away (security M-1).
create function pg_temp.asked(who int, a timestamptz, b timestamptz) returns text language sql as $$
  select pg_temp.val(pg_temp.p(who), format('select string_agg(busy_from || ''/'' || busy_to, '' '' order by busy_from) from public.meeting_conflicts(%L, %L, array[pg_temp.p(12)])', a, b));
$$;
insert into public.calendar_busy (person_id, gcal_event_id, starts_at, ends_at) values
  (pg_temp.p(12), 'm1', pg_temp.at(14), pg_temp.at(14.5)), (pg_temp.p(12), 'm2', pg_temp.at(14.5), pg_temp.at(15)),
  (pg_temp.p(12), 'past', now() - interval '3 days', now() - interval '70 hours'),
  (pg_temp.p(12), 'running', now() - interval '2 hours', now() + interval '1 minute'),
  (pg_temp.p(12), 'far', now() + interval '91 days', now() + interval '92 days');
select is(pg_temp.asked(8, pg_temp.at(14.25), pg_temp.at(16)), pg_temp.at(14.25) || '/' || pg_temp.at(15), 'two appointments in a row are one busy time, cut to the window');
select is(pg_temp.asked(8, now() - interval '6 days', now() + interval '1 minute'), now() || '/' || (now() + interval '1 minute'), 'nothing before now');
select is(pg_temp.asked(8, now() + interval '91 days', now() + interval '91 days 1 hour'), null, 'nothing for a window more than 90 days ahead');
select is(pg_temp.asked(8, pg_temp.at(0), pg_temp.at(30)), pg_temp.at(0) || '/' || pg_temp.at(30), 'a window over 24 hours: one row for all of it');
select is(pg_temp.val(pg_temp.p(12), $q$ select string_agg(coalesce(title, 'busy'), ',' order by title nulls last) from public.meeting_conflicts(pg_temp.at(0), pg_temp.at(30), array[pg_temp.p(12)]) $q$),
  'Private candidate talk,busy', 'where a meeting the person may see still has its name');
update public.calendar_busy set cleared_at = now();

-- ---- booking ---------------------------------------------------------------------------------------------
create function pg_temp.book(who int, h1 numeric, h2 numeric, people int[], reason text default null, mid uuid default null, guests text[] default '{}', seen jsonb default '[]')
  returns jsonb language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(who), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    res := public.save_meeting(mid, jsonb_build_object('kind', 'internal', 'title', '  Plan the week ', 'starts_at', pg_temp.at(h1), 'ends_at', pg_temp.at(h2)),
             (select coalesce(jsonb_agg(jsonb_build_object('person_id', pg_temp.p(x), 'required', true)), '[]') from unnest(people) x), guests, reason, seen)::text;
  exception when others then res := jsonb_build_object('error', sqlstate, 'message', sqlerrm)::text;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res::jsonb;
end $$;

create temp table r1 as select pg_temp.book(8, 10.5, 11.5, '{12}') as j;
select is((select j ->> 'saved' from r1), 'false', 'a clash without a reason: not saved');
select is((select j -> 'conflicts' -> 0 from r1),
  (select to_jsonb(x) from (select pg_temp.p(12) as person_id, pg_temp.at(10.5) as busy_from, pg_temp.at(11) as busy_to, null::uuid as meeting_id, null::text as title) x),
  'the clash comes back as a person and a time, with no title');
select is((select count(*)::int from public.meetings where title = 'Plan the week'), 0, 'and nothing was written');

select is(pg_temp.book(8, 10.5, 11.5, '{12}', 'A reason') -> 'conflicts', (select j -> 'conflicts' from r1), 'a reason for a clash nobody was shown: refused, with the list');
-- A second clash turns up after the first was shown: Google says Talent is busy from 11:15 too.
insert into public.calendar_busy (person_id, gcal_event_id, starts_at, ends_at) values (pg_temp.p(12), 'new', pg_temp.at(11.25), pg_temp.at(12));
create temp table r1b as select pg_temp.book(8, 10.5, 11.5, '{12}', 'A reason', null, '{}', (select j -> 'conflicts' from r1)) as j;
select is((select (j ->> 'saved') || ' ' || jsonb_array_length(j -> 'conflicts') from r1b), 'false 2', 'a new clash is not saved over: the present list comes back');
select is(pg_temp.book(8, 10.5, 11.5, '{12}', null, null, '{}', (select j -> 'conflicts' from r1b)) ->> 'saved', 'false', 'a shown clash still needs a reason');
update public.calendar_busy set cleared_at = now();
select is(pg_temp.book(8, 10.5, 11.5, '{12}', null) -> 'conflicts', (select j -> 'conflicts' from r1), 'the second clash is resolved: it is off the list');

create temp table r2 as select pg_temp.book(8, 10.5, 11.5, '{12}', 'Client can only do this time', null, '{Guest@Client.test}', (select j -> 'conflicts' from r1b)) as j;
select is((select j ->> 'saved' from r2), 'true', 'with a reason, and every clash shown, it is saved');
select results_eq($$ select title, status, organizer_id, conflict_reason, meet_url, gcal_event_id, gcal_synced_at from public.meetings where id = (select (j ->> 'id')::uuid from r2) $$,
  $$ values ('Plan the week', 'scheduled', pg_temp.p(8), 'Client can only do this time', null::text, null::text, null::timestamptz) $$,
  'the reason is kept; there is no Meet link and nothing claims Google has it');
select results_eq($$ select person_id, external_email::text, response::text, required, removed_at is null from public.meeting_participants
                     where meeting_id = (select (j ->> 'id')::uuid from r2) order by person_id nulls last $$,
  $$ values (pg_temp.p(8), null::text, 'accepted', true, true), (pg_temp.p(12), null, 'needs_action', true, true), (null, 'guest@client.test', 'needs_action', false, true) $$,
  'the organiser is on it and has accepted; the others are asked');
select is((select array_agg(recipient_id) from public.notifications where kind = 'meeting_invite' and record_id = (select (j ->> 'id')::uuid from r2)),
  array[pg_temp.p(12)], 'the person added is told, the organiser is not');
select is(pg_temp.book(8, 20, 21, '{12}', 'not needed') ->> 'saved', 'true', 'no clash: saved');
select is((select conflict_reason from public.meetings where starts_at = pg_temp.at(20)), null, 'and a reason that was not needed is not kept');
select is(pg_temp.book(8, 21, 20, '{}') ->> 'error', '22023', 'an end before the start is refused');
select is(pg_temp.book(8, 22, 23, '{}', null, null, '{not-an-email}') ->> 'error', '22023', 'a bad guest email is refused');
select is(pg_temp.book(8, 22, 23, '{}', null, null, '{lokesh.test@kigantoglobal.test}') ->> 'error', '22023',
  'a colleague is added as a person, so the clash check covers them');
update public.people set work_email = 'Lokesh.Test@KigantoGlobal.test' where id = pg_temp.p(12);
select is(pg_temp.book(8, 22, 23, '{}', null, null, '{lokesh.test@kigantoglobal.test}') ->> 'error', '22023', 'however their address is written');
-- The same limits without save_meeting (security L-5).
select is(pg_temp.run_as(pg_temp.p(8), $q$ insert into public.meetings (kind, title, starts_at, ends_at, organizer_id) values ('internal', repeat('x', 201), pg_temp.at(1), pg_temp.at(2), pg_temp.p(8)) $q$),
  '23514', 'a title of 201 characters is refused in the table too');
select is((select array_agg(pg_temp.run_as(pg_temp.p(8), format('insert into public.meeting_participants (meeting_id, external_email) values (%L, %L)', (select j ->> 'id' from r2), e)))
           from unnest(array['not-an-email', 'LOKESH.test@kigantoglobal.test', 'ok@client.test']) e), array['23514', '23514', '1'], 'and a bad guest email or a colleague');

-- ---- changing --------------------------------------------------------------------------------------------
create temp table mine as select (j ->> 'id')::uuid as id from r2;
grant select on mine to authenticated;
update public.meetings set gcal_synced_at = now(), gcal_event_id = 'fixture-event', meet_url = 'https://meet.google.com/abc-defg-hij' where id = (select id from mine);
select is(pg_temp.book(12, 12, 13, '{}', null, (select id from mine)) ->> 'error', '42501', 'a participant does not change the meeting');
select is(pg_temp.book(1, 12, 13, '{}', null, (select id from mine)) ->> 'error', '42501', 'nor the Founder: only the organiser');
select is(pg_temp.book(8, 12, 13, '{9}', null, (select id from mine)) ->> 'saved', 'true', 'the organiser moves it and swaps the people');
select results_eq($$ select starts_at, gcal_synced_at is null, conflict_reason from public.meetings where id = (select id from mine) $$,
  $$ values (pg_temp.at(12), true, null::text) $$, 'moved, waiting for the sync, and the old reason is gone');
select results_eq($$ select person_id, removed_at is null from public.meeting_participants where meeting_id = (select id from mine) order by person_id nulls last $$,
  $$ values (pg_temp.p(8), true), (pg_temp.p(9), true), (pg_temp.p(12), false), (null, false) $$,
  'people and guests taken off are kept with a time, not deleted (G-02)');
select is(pg_temp.val(pg_temp.p(12), 'select count(*) from public.meetings where id = (select id from mine)'), '0', 'a person taken off no longer sees it');
select is(pg_temp.val(pg_temp.p(9), 'select count(*) from public.meetings where id = (select id from mine)'), '1', 'a person added does');
select is(pg_temp.book(8, 12, 13, '{9,12}', null, (select id from mine)) ->> 'saved', 'true', 'put back on');
select is((select count(*)::int from public.meeting_participants where meeting_id = (select id from mine) and person_id = pg_temp.p(12)), 1, 'the same row, not a second one');

-- ---- answers, and the columns nobody writes by hand --------------------------------------------------------
select is(pg_temp.act(pg_temp.p(12), $q$ select public.meeting_respond((select id from mine), 'declined') $q$), 'ok', 'a participant declines');
select is(pg_temp.val(pg_temp.p(8), $q$ select count(*) from public.meeting_conflicts(pg_temp.at(12), pg_temp.at(13), array[pg_temp.p(12)]) $q$), '0', 'and is free at that time again');
select is(pg_temp.book(8, 13, 14, '{9,12}', null, (select id from mine)) ->> 'saved', 'true', 'the meeting moves');
select is((select bool_or(body ~ 'You declined the earlier time') from public.notifications where record_id = (select id from mine) and recipient_id = pg_temp.p(12) and title like 'Moved: %'),
  true, 'someone who declined is told of the new time');
select is((select bool_or(body ~ 'You declined') from public.notifications where record_id = (select id from mine) and recipient_id = pg_temp.p(9) and title like 'Moved: %'),
  false, 'the others are told without that');
select matches(pg_temp.act(pg_temp.p(10), $q$ select public.meeting_respond((select id from mine), 'accepted') $q$), '^42501', 'someone not on it cannot answer');
select matches(pg_temp.act(pg_temp.p(12), $q$ select public.meeting_respond((select id from mine), 'needs_action') $q$), '^22023', 'an answer is yes, no or maybe');
select is(pg_temp.run_as(pg_temp.p(8), $q$ update public.meetings set meet_url = 'https://meet.google.com/aaa-bbbb-ccc' where id = (select id from mine) $q$), '42501', 'nobody types a Meet link');
select is(pg_temp.run_as(pg_temp.p(8), $q$ update public.meetings set gcal_synced_at = now() where id = (select id from mine) $q$), '42501', 'nor says that Google has it');
select is(pg_temp.run_as(pg_temp.p(8), $q$ update public.meeting_participants set gcal_response = 'accepted' where meeting_id = (select id from mine) $q$), '42501', 'nor what somebody answered in Google');
select is(pg_temp.run_as(pg_temp.p(8), $q$ update public.meetings set status = 'done' where id = (select id from mine) $q$), '23514', 'a meeting that has not started is not done');
select is(pg_temp.act(pg_temp.p(8), $q$ update public.meetings set status = 'cancelled' where id = (select id from mine) $q$), 'ok', 'the organiser cancels');
select is((select array_agg(recipient_id order by recipient_id) from public.notifications where record_id = (select id from mine) and title like 'Cancelled: %'),
  array[pg_temp.p(9)], 'the people still coming are told');
select is(pg_temp.run_as(pg_temp.p(8), $q$ update public.meetings set status = 'scheduled' where id = (select id from mine) $q$), '42501', 'cancelled is final');
-- An organiser who can no longer see the brand (here Talent, booked on one they never could).
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, brand_id) values
  ('27a00000-0000-4000-8000-000000000009', 'internal', 'Lost the brand', pg_temp.at(16), pg_temp.at(17), pg_temp.p(12),
   (select id from public.brands order by id limit 1));
select is(pg_temp.val(pg_temp.p(12), $q$ select public.can_link_meeting((select brand_id from public.meetings where id = '27a00000-0000-4000-8000-000000000009'), null, null) $q$), 'false', 'they may not link that brand');
select is(pg_temp.run_as(pg_temp.p(12), $q$ update public.meetings set title = 'New title' where id = '27a00000-0000-4000-8000-000000000009' $q$), '42501', 'so they no longer change the meeting');
select is(pg_temp.run_as(pg_temp.p(12), $q$ update public.meetings set status = 'cancelled', brand_id = null where id = '27a00000-0000-4000-8000-000000000009' $q$), '42501', 'cancelling changes no link');
select is(pg_temp.act(pg_temp.p(12), format($q$ update public.meetings set status = 'cancelled', brand_id = %L where id = '27a00000-0000-4000-8000-000000000009' $q$,
  (select id from public.brands order by id offset 1 limit 1))),
  '42501: meetings: a cancelled meeting keeps its brand, opportunity and project', 'nor moves the meeting to another brand');
select is(pg_temp.act(pg_temp.p(12), $q$ update public.meetings set status = 'cancelled' where id = '27a00000-0000-4000-8000-000000000009' $q$), 'ok', 'but they can still cancel it');
select is((select status from public.meetings where id = '27a00000-0000-4000-8000-000000000009'), 'cancelled', 'and it is cancelled');
select is((select array_agg(pg_temp.run_as(pg_temp.p(n), 'delete from public.meetings')) from generate_series(1, 14) n),
  array_fill('42501'::text, array[14]), 'nobody deletes a meeting');
select is(pg_temp.vals('select connected from public.calendar_status()'),
  (select string_agg(n || ' false', ' | ' order by n) from generate_series(1, 14) n), 'everyone may learn that Google Calendar is not connected');

select * from finish();
rollback;

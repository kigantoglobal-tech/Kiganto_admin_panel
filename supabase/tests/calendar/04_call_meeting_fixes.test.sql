-- P5 sales, fix round (20261227180000_47_sales_fixes, P5-round2-sales-review F-1, F-2, F-3, F-6, F-8; 20261228001000_48_organiser_back, S-3). Fictional rows in a
-- rolled-back transaction. People (seed): 02 bh, 05 hos, 06 exec, 07 ops, 08 am, 09 tl, 10 emp. 42: a second Sales executive.
begin;
select plan(47);
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('p5salesfix:' || p)::uuid $$;
create function pg_temp.at(h numeric) returns timestamptz language sql stable as $$
  select (date_trunc('day', now() at time zone 'UTC') + interval '1 day' + h * interval '1 hour') at time zone 'UTC' $$;
grant execute on function pg_temp.p(int), pg_temp.i(text), pg_temp.at(numeric) to authenticated;
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status, auth_user_id)
select pg_temp.p(42), 'sf42.fixture@kigantoglobal.test', 'Second Fixture', 'Second F.', 'sales_exec', d.unit_id, d.id, pg_temp.p(5), 'active', pg_temp.p(42)
from public.departments d where d.code = 'sales';
create function pg_temp.act(n int, q text, p_value boolean default false) returns text language plpgsql as $$
declare
  r bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if p_value then
      execute q into res;
    else
      execute q;
      get diagnostics r = row_count;
      res := 'ok ' || r;
    end if;
  exception when others then res := sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create temp table last_answer (j jsonb);
create function pg_temp.save(n int, p text, p_call jsonb, p_new boolean default false) returns text language plpgsql as $$
declare
  res text := pg_temp.act(n, format('select public.save_call(%L, %L, %L)', pg_temp.i(p), p_call,
    case when not p_new then (select c.updated_at from public.calls c where c.id = pg_temp.i(p)) end), true);
begin
  delete from last_answer;
  if res ~ '^\{' then
    insert into last_answer values (res::jsonb);
  end if;
  return case when res !~ '^\{' then res when (res::jsonb ->> 'saved')::boolean then 'saved' when res::jsonb ? 'conflicts' then 'clash' else 'refused' end;
end $$;
create function pg_temp.both(p text) returns text language sql volatile as $$
  select c.status || ' ' || round(extract(epoch from c.scheduled_at - pg_temp.at(0)) / 3600, 1) || ' | '
    || coalesce(m.status || ' ' || round(extract(epoch from m.starts_at - pg_temp.at(0)) / 3600, 1) || ' '
    || (select string_agg(right(mp.person_id::text, 2), ',' order by mp.person_id) from public.meeting_participants mp where mp.meeting_id = m.id and mp.removed_at is null), 'no meeting')
  from public.calls c left join public.meetings m on m.id = c.meeting_id where c.id = pg_temp.i(p) $$;
create function pg_temp.plan(n int, p text, h numeric, p_owner int, p_deal text default 'D') returns text language sql as $$
  select pg_temp.save(n, p, jsonb_build_object('opportunity_id', pg_temp.i(p_deal), 'kind', 'c1', 'scheduled_at', pg_temp.at(h), 'owner_id', pg_temp.p(p_owner)), true) $$;
create function pg_temp.meeting(p text) returns uuid language sql volatile as $$ select meeting_id from public.calls where id = pg_temp.i(p) $$;
create temp table seen (id uuid primary key);
create function pg_temp.told() returns text language plpgsql as $$
declare v text;
begin
  select coalesce(string_agg(right(n.recipient_id::text, 2) || ' ' || n.title, ', ' order by n.recipient_id, n.title), '-') into v
  from public.notifications n where n.id not in (select s.id from seen s);
  insert into seen select n.id from public.notifications n on conflict do nothing;
  return v;
end $$;
insert into public.opportunities (id, code, company_name, source, owner_id, account_manager_id, stage) values
  (pg_temp.i('D'), 'OPP-SF1', 'SF Foods', 'website', pg_temp.p(6), pg_temp.p(8), 'contacted'),
  (pg_temp.i('E'), 'OPP-SF2', 'SF Other', 'website', pg_temp.p(6), null, 'contacted');

-- ---- F-1: a no-show call gets another person ----
select is(pg_temp.plan(7, 'a', 4, 6) || ' ' || pg_temp.both('a'), 'saved scheduled 4.0 | scheduled 4.0 06,07', 'Sales Ops plans a call of the Sales executive');
select is(pg_temp.save(7, 'a', '{"status": "no_show"}') || ' ' || pg_temp.both('a'), 'saved no_show 4.0 | scheduled 4.0 06,07', 'nobody came');
select is(pg_temp.save(7, 'a', jsonb_build_object('owner_id', pg_temp.p(8))) || ' ' || pg_temp.both('a'), 'saved no_show 4.0 | scheduled 4.0 07,08', 'F-1: handed over: the new person is on the meeting, the other is off');
select is(pg_temp.save(7, 'a', jsonb_build_object('scheduled_at', pg_temp.at(9))) || ' ' || pg_temp.both('a'), 'saved no_show 9.0 | scheduled 4.0 07,08', 'another time alone does not move it yet');
select is(pg_temp.save(7, 'a', jsonb_build_object('status', 'rescheduled', 'scheduled_at', pg_temp.at(12))) || ' ' || pg_temp.both('a'), 'saved rescheduled 12.0 | scheduled 12.0 07,08', 'planned anew: with the new person');

-- ---- F-3: a no-show call whose meeting gets a new time ----
select is(pg_temp.save(7, 'a', '{"status": "no_show"}'), 'saved', 'nobody came again');
select is(pg_temp.act(7, format('update public.meetings set starts_at = %L, ends_at = %L where id = %L', pg_temp.at(15), pg_temp.at(16), pg_temp.meeting('a'))) || ' ' || pg_temp.both('a'),
  'ok 1 rescheduled 15.0 | scheduled 15.0 07,08', 'F-3: the organiser moves the meeting: the call is planned again');

-- ---- F-2: who lost the deal ----
select is(pg_temp.plan(6, 'b', 20, 6) || ' ' || pg_temp.plan(6, 'c', 22, 6) || ' ' || pg_temp.plan(6, 'd', 24, 8) || ' ' || pg_temp.plan(6, 'e', 26, 6, 'E') || ' ' || pg_temp.plan(6, 'g', 28, 6),
  'saved saved saved saved saved', 'the Sales executive plans five calls');
update public.opportunities set owner_id = pg_temp.p(42) where id = pg_temp.i('D');
update public.opportunities set owner_id = null where id = pg_temp.i('E');
select pg_temp.told() as _ \g /dev/null
create temp table m as select x as p, pg_temp.meeting(x) as id from unnest('{b,c,d,e,g}'::text[]) x;
grant select on m to authenticated;
create function pg_temp.cancel(n int, x text) returns text language sql as $$
  select pg_temp.act(n, format('update public.meetings set status = ''cancelled'' where id = (select id from m where p = %L)', x)) $$;
select is(pg_temp.act(6, format('update public.calls set status = ''cancelled'' where id = %L', pg_temp.i('b'))), 'ok 0', 'they may not change the call any more');
select is(pg_temp.cancel(6, 'b') || ' ' || pg_temp.both('b'), 'ok 1 scheduled 20.0 | no meeting', 'F-2: they cancel the meeting: the call stays planned, without a meeting');
select is(pg_temp.told(), '08 A call needs a new meeting: C1 call: SF Foods, 42 A call needs a new meeting: C1 call: SF Foods', 'the new owner of the deal and the Account Manager are told');
select is((select n.link_path || ' ' || n.record_type || ' ' || (n.body ~ 'was cancelled by somebody who cannot change the call\. The call is still planned for') from public.notifications n where n.title like 'A call needs%' limit 1),
  '/sales/OPP-SF1 opportunity true', 'with the way to the call');
select is(pg_temp.save(42, 'b', '{}') || ' ' || pg_temp.both('b'), 'saved scheduled 20.0 | scheduled 20.0 06,42', 'the next save books a new meeting');
select pg_temp.told() as _ \g /dev/null
select is(pg_temp.cancel(6, 'd') || ' ' || pg_temp.both('d') || ' ' || pg_temp.told(), 'ok 1 scheduled 24.0 | no meeting 08 A call needs a new meeting: C1 call: SF Foods, 08 Cancelled: C1 call: SF Foods',
  'whoever has the call and may change it is the one who is told');
select is(pg_temp.cancel(6, 'e') || ' ' || pg_temp.both('e') || ' ' || pg_temp.told(), 'ok 1 scheduled 26.0 | no meeting 05 A call needs a new meeting: C1 call: SF Other', 'a deal with nobody: the Head of Sales');
update public.people set auth_user_id = null where id = pg_temp.p(5);
select private.tell_call_without_meeting(pg_temp.i('e'), x, x, pg_temp.p(6)) as _ from public.meetings x where x.id = (select id from m where p = 'e') \g /dev/null
select is(pg_temp.told(), '02 A call needs a new meeting: C1 call: SF Other', 'the Head of Sales has no login: the Business Head');
update public.people set auth_user_id = id where id = pg_temp.p(5);
-- From Google Calendar nobody is signed in: the organiser decides.
create function pg_temp.google(x text, p_what text) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  execute format('update public.meetings set %s, updated_by = null where id = (select id from m where p = %L)', p_what, x);
  return 'done';
end $$;
select is(pg_temp.google('c', format('starts_at = %L, ends_at = %L', pg_temp.at(30), pg_temp.at(31))) || ' ' || pg_temp.both('c'), 'done scheduled 22.0 | no meeting', 'moved in Google by an organiser who may not change the call: the call stays');
select is(pg_temp.told(), '06 Moved: C1 call: SF Foods, 08 A call needs a new meeting: C1 call: SF Foods, 42 A call needs a new meeting: C1 call: SF Foods', 'and the same people are told, beside who is on the meeting');
select is((select status from public.meetings where id = (select id from m where p = 'c')), 'scheduled', 'the meeting itself moved, as Google says');
update public.opportunities set owner_id = pg_temp.p(6) where id = pg_temp.i('D');
select is(pg_temp.google('g', format('starts_at = %L, ends_at = %L', pg_temp.at(33), pg_temp.at(34))) || ' ' || pg_temp.both('g'), 'done scheduled 33.0 | scheduled 33.0 06', 'an organiser who may: the call follows');
select is(pg_temp.google('g', 'status = ''cancelled''') || ' ' || pg_temp.both('g') || ' ' || pg_temp.told(), 'done cancelled 33.0 | cancelled 33.0 06 06 Cancelled: C1 call: SF Foods, 06 Moved: C1 call: SF Foods', 'also when it is cancelled there, and no new meeting is asked for');
select is(coalesce(current_setting('request.jwt.claims', true), ''), '', 'asking about the organiser leaves nobody signed in');
select is((select string_agg(n || ' ' || split_part(pg_temp.act(n, format('select private.could_change_call(%L, %L)', pg_temp.p(6), pg_temp.i('a'))), ' ', 1), ', ' order by n) from unnest(array[1, 2, 6, 10]) n),
  '1 42501, 2 42501, 6 42501, 10 42501', 'nobody signed in asks what somebody else may do');

-- ---- F-6: the organiser has left ----
select is(pg_temp.plan(6, 'h', 40, 8) || ' ' || pg_temp.plan(6, 'k', 44, 8) || ' ' || pg_temp.plan(6, 'n', 48, 8), 'saved saved saved', 'three calls, planned by the Sales executive for the Account Manager');
update public.meetings set gcal_event_id = 'ev' || id, gcal_synced_at = clock_timestamp() where id in (pg_temp.meeting('h'), pg_temp.meeting('k'), pg_temp.meeting('n'));
insert into public.meeting_participants (meeting_id, person_id, required) values (pg_temp.meeting('h'), pg_temp.p(9), false);
insert into public.meeting_participants (meeting_id, external_email, required) values (pg_temp.meeting('h'), 'guest@sf-foods.test', false);
insert into m values ('h', pg_temp.meeting('h')), ('k', pg_temp.meeting('k')), ('n', pg_temp.meeting('n'));
update public.meetings set gcal_synced_at = clock_timestamp(), gcal_error = null where id in (select id from m where p in ('h', 'k', 'n'));
update public.people set employment_status = 'exited', exit_on = current_date - 1 where id = pg_temp.p(6);
select pg_temp.told() as _ \g /dev/null
select is(pg_temp.save(8, 'h', '{"decisions": "x"}') || ' ' || (pg_temp.meeting('h') = (select id from m where p = 'h')) || ' ' || (select j ? 'organiser_left' from last_answer), 'saved true false', 'another change leaves the meeting alone');
select is(pg_temp.save(8, 'h', jsonb_build_object('scheduled_at', pg_temp.at(40.5))) || ' ' || pg_temp.both('h'), 'saved scheduled 40.5 | scheduled 40.5 08,09', 'F-6: the call moves: a new meeting of whoever moved it, with the same people; the old one is no clash');
select is((select (m2.id <> m.id) || ' ' || right(m2.organizer_id::text, 2) || ' ' || (select status from public.meetings where id = m.id) from m, public.meetings m2 where m.p = 'h' and m2.id = pg_temp.meeting('h')), 'true 08 cancelled', 'the old one is cancelled');
select is((select j -> 'organiser_left' from last_answer), '{"guests": true, "in_google": true}'::jsonb, 'and the page is told that Google still has it, and that guests are to be asked again');
select is(pg_temp.told() ~ '09 Cancelled: C1 call: SF Foods, 09 Meeting: C1 call: SF Foods', true, 'its people are told of both');
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id) values (pg_temp.i('busy'), 'internal', 'Busy', pg_temp.at(60), pg_temp.at(61), pg_temp.p(8));
insert into public.meeting_participants (meeting_id, person_id) values (pg_temp.i('busy'), pg_temp.p(8));
select is(pg_temp.save(5, 'k', jsonb_build_object('scheduled_at', pg_temp.at(60))) || ' ' || pg_temp.both('k') || ' ' || (pg_temp.meeting('k') = (select id from m where p = 'k')), 'clash scheduled 44.0 | scheduled 44.0 06,08 true', 'a clash at the new time: the old meeting is as it was');
select is(pg_temp.act(5, format('update public.calls set owner_id = %L where id = %L', pg_temp.p(5), pg_temp.i('k'))) || ' ' || pg_temp.both('k'), 'ok 1 scheduled 44.0 | scheduled 44.0 05,06', 'taken with one press: the people of the meeting follow');
select is(pg_temp.save(8, 'n', '{"status": "cancelled"}') || ' ' || pg_temp.both('n'), 'saved cancelled 48.0 | cancelled 48.0 06,08', 'a cancelled call cancels it');
select is((select jsonb_path_query_array(public.calendar_work(true), '$.push[*].meeting_id') @> to_jsonb(x.id::text) from m x where x.p = 'k'), false, 'the sync cannot send these');
select is((select string_agg(x.p || ' ' || coalesce(g.gcal_error, 'silent'), ', ' order by x.p) from m x join public.meetings g on g.id = x.id where x.p in ('h', 'k', 'n')),
  'h organiser_left, k organiser_left, n organiser_left', 'and each of them says so, instead of nothing');
select is((select gcal_error from public.meetings where id = pg_temp.meeting('h')), null, 'the new meeting is sent as any other');
select is(pg_temp.act(10, format('select private.leaver_meeting(%L)', pg_temp.i('k')), true), null, 'who may not change the call learns nothing of its meeting');
select is(pg_temp.act(10, format('select private.drop_leaver_meeting(%L)', pg_temp.i('k'))), '42501 You cannot plan this call.', 'and cancels nothing');
select is(pg_temp.act(8, format('select private.drop_leaver_meeting(%L)', pg_temp.i('h'))), '42501 You cannot plan this call.', 'nor does anybody a meeting whose organiser is here');

-- ---- S-3: the organiser has access again ----
create function pg_temp.marks() returns text language sql volatile as $$
  select string_agg(x.p || ' ' || coalesce(g.gcal_error, '-'), ', ' order by x.p) from m x join public.meetings g on g.id = x.id where x.p in ('h', 'k', 'n') $$;
create temp table run (j jsonb);
create function pg_temp.sync() returns void language sql volatile as $$ delete from run; insert into run select public.calendar_work(true) $$;
create function pg_temp.sent(x text) returns text language sql volatile as $$
  select coalesce((select concat_ws(' ', case when (e ->> 'cancelled')::boolean then 'cancelled' else 'planned' end, e ->> 'event_id' = 'ev' || g.id, (e ->> 'starts_at')::timestamptz = g.starts_at,
                                    (select count(*) from jsonb_array_elements(e -> 'attendees')))
                   from run, jsonb_array_elements(j -> 'push') e where e ->> 'meeting_id' = g.id::text), 'not sent')
  from m x join public.meetings g on g.id = x.id where x.p = $1 $$;
update public.people set employment_status = 'active', exit_on = null, auth_user_id = null where id = pg_temp.p(6);
select pg_temp.sync() as _ \g /dev/null
select is(pg_temp.marks() || ' | ' || pg_temp.sent('k'), 'h organiser_left, k organiser_left, n organiser_left | not sent', 'S-3: back, but not signed in yet: Google cannot be told, and the meetings still say so');
update public.people set auth_user_id = id where id = pg_temp.p(6);
update public.meetings set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour', gcal_error = 'organiser_left' where id = (select id from m where p = 'n');
update public.meetings set gcal_error = 'organiser_left' where id = (select id from m where p = 'n');
update public.meetings set gcal_error = 'http_404' where id = pg_temp.meeting('a');
select pg_temp.sync() as _ \g /dev/null
select is(pg_temp.marks(), 'h -, k -, n organiser_left', 'S-3: signed in: the mark is gone; one that is over keeps it');
select is(pg_temp.sent('k'), 'planned t t 2', 'S-3: the same run sends the meeting as it stands now, to its event, with the people of today');
select is(pg_temp.sent('h'), 'cancelled t t 4', 'S-3: and the one that was replaced is cancelled in Google too');
select is((select gcal_error from public.meetings where id = pg_temp.meeting('a')), 'http_404', 'S-3: what Google itself refused is not tried again');
update public.people set employment_status = 'exited' where id = pg_temp.p(6);
select pg_temp.sync() as _ \g /dev/null
select is(pg_temp.marks() || ' | ' || pg_temp.sent('k'), 'h organiser_left, k organiser_left, n organiser_left | not sent', 'S-3: gone again before Google answered: marked again');

-- ---- F-8: a call with a meeting stays on its deal ----
select is(split_part(pg_temp.act(5, format('update public.calls set opportunity_id = %L where id = %L', pg_temp.i('E'), pg_temp.i('a'))), ',', 1), 'P0001 This call has a meeting in the calendar', 'F-8: not to another deal');
select is(split_part(pg_temp.act(5, format('update public.calls set kind = ''c2'' where id = %L', pg_temp.i('a'))), ',', 1), 'P0001 This call has a meeting in the calendar', 'nor of another type');
insert into public.calls (id, opportunity_id, kind, scheduled_at) values (pg_temp.i('z'), pg_temp.i('D'), 'c1', pg_temp.at(70));
select is(pg_temp.act(5, format('update public.calls set opportunity_id = %L where id = %L', pg_temp.i('E'), pg_temp.i('z'))), 'ok 1', 'one without a meeting may move, as before');
select * from finish();
rollback;

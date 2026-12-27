-- P5 sales (20261227120000_45_call_meetings): a planned call and its meeting are one step (docs/02 F3, F16), move together,
-- and an account review in the future is planned, not held (F7). Fictional rows in a rolled-back transaction.
-- People (seed): 01 founder, 02 bh, 03 dmh, 05 hos, 06 exec, 07 ops, 08 am, 09 tl, 10 emp, 11 hr, 13 fin.
begin;
select plan(55);
create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.i(p text) returns uuid language sql immutable as $$ select md5('p5sales:' || p)::uuid $$;
-- Tomorrow in UTC, at an hour.
create function pg_temp.at(h numeric) returns timestamptz language sql stable as $$
  select (date_trunc('day', now() at time zone 'UTC') + interval '1 day' + h * interval '1 hour') at time zone 'UTC' $$;
grant execute on function pg_temp.p(int), pg_temp.i(text), pg_temp.at(numeric) to authenticated;
update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
-- One statement as that person, kept: its value (or ok <rows>), or the SQLSTATE and message.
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
-- save_call as that person: 'saved', 'refused', the clashes, or the error.
create function pg_temp.save(n int, p_id uuid, p_call jsonb, p_new boolean default false, p_reason text default null, p_seen jsonb default '[]') returns text language plpgsql as $$
declare
  res text := pg_temp.act(n, format('select public.save_call(%L, %L, %L, %L, %L)', p_id, p_call,
    case when not p_new then (select c.updated_at from public.calls c where c.id = p_id) end, p_reason, p_seen), true);
begin
  return case when res !~ '^\{' then res when (res::jsonb ->> 'saved')::boolean then 'saved'
              when res::jsonb ? 'conflicts' then 'clash ' || jsonb_array_length(res::jsonb -> 'conflicts') else 'refused' end;
end $$;
create function pg_temp.seen(n int, p_id uuid, p_call jsonb, p_new boolean default false) returns jsonb language sql as $$
  select pg_temp.act(n, format('select public.save_call(%L, %L, %L) -> ''conflicts''', p_id, p_call,
    case when not p_new then (select c.updated_at from public.calls c where c.id = p_id) end), true)::jsonb $$;
-- A call and its meeting: status and hour of both, and who is on it.
create function pg_temp.both(p text) returns text language sql volatile as $$
  select c.status || ' ' || round(extract(epoch from c.scheduled_at - pg_temp.at(0)) / 3600, 1) || ' | '
    || coalesce(m.status || ' ' || round(extract(epoch from m.starts_at - pg_temp.at(0)) / 3600, 1) || '-' || round(extract(epoch from m.ends_at - pg_temp.at(0)) / 3600, 1) || ' '
    || (select string_agg(right(mp.person_id::text, 2) || case when mp.required then '' else '?' end, ',' order by mp.person_id)
        from public.meeting_participants mp where mp.meeting_id = m.id and mp.removed_at is null), 'no meeting')
  from public.calls c left join public.meetings m on m.id = c.meeting_id where c.id = pg_temp.i(p) $$;
create function pg_temp.reason(p text) returns text language sql volatile as $$
  select coalesce(m.conflict_reason, 'none') from public.meetings m join public.calls c on c.meeting_id = m.id where c.id = pg_temp.i(p) $$;
create function pg_temp.state(p text) returns text language sql volatile as $$ select status from public.meetings where id = pg_temp.i(p) $$;
create function pg_temp.c(p_kind text, h numeric, p_owner int, p_deal text default 'D') returns jsonb language sql stable as $$
  select jsonb_build_object('opportunity_id', pg_temp.i(p_deal), 'kind', p_kind, 'status', 'scheduled', 'scheduled_at', pg_temp.at(h),
                            'owner_id', case when p_owner is not null then pg_temp.p(p_owner) end) $$;

insert into public.brands (id, slug, name, kind, status, account_manager_id, client_since) values
  (pg_temp.i('B'), '', 'P5 loaded client', 'client', 'active', pg_temp.p(8), current_date - 400);
insert into public.opportunities (id, company_name, source, owner_id, account_manager_id, stage) values
  (pg_temp.i('D'), 'P5 Fictional Foods', 'website', pg_temp.p(6), pg_temp.p(8), 'contacted'),
  (pg_temp.i('E'), 'P5 Other deal', 'website', pg_temp.p(5), null, 'contacted');
create temp table n0 as select (select count(*) from public.meetings) as meetings;
create function pg_temp.made() returns bigint language sql volatile as $$ select count(*) - (select meetings from n0) from public.meetings $$;

-- ---- planning: one step ----
select is(pg_temp.save(6, pg_temp.i('c1'), pg_temp.c('c1', 4, 8), true), 'saved', 'the Sales executive plans a C1 for the Account Manager');
select is(pg_temp.both('c1'), 'scheduled 4.0 | scheduled 4.0-5.0 06,08', 'its meeting: one hour, whoever planned it and whoever takes it');
select is((select m.kind || ' | ' || m.title || ' | ' || (m.opportunity_id = pg_temp.i('D')) || ' | ' || (m.organizer_id = pg_temp.p(6)) || ' | ' || coalesce(m.meet_url, 'no link')
           from public.meetings m join public.calls c on c.meeting_id = m.id where c.id = pg_temp.i('c1')),
  'client_call | C1 call: P5 Fictional Foods | true | true | no link', 'a client call on the deal; without a calendar connection it has no link, and is there');
select is((select count(*)::int from public.meeting_participants mp join public.calls c on c.meeting_id = mp.meeting_id where c.id = pg_temp.i('c1') and mp.external_email is not null), 0, 'the client is not invited');
select is(pg_temp.act(5, 'select count(*) from public.meetings where kind = ''client_call'' and opportunity_id = pg_temp.i(''D'')', true), '1', 'the Head of Sales has it under Client calls');
select is(pg_temp.save(6, pg_temp.i('c1'), pg_temp.c('c1', 4, 8), true), '23505 duplicate key value violates unique constraint "calls_pkey"', 'a second press with the same id saves nothing');
select is(pg_temp.made(), 1::bigint, 'and there is one meeting');
select is(pg_temp.save(7, pg_temp.i('past'), pg_temp.c('sales_call', -72, 6), true) || ' ' || pg_temp.both('past'), 'saved scheduled -72.0 | no meeting', 'a call that is over needs no place in the calendar');
select is(pg_temp.save(6, pg_temp.i('long'), pg_temp.c('growth_plan', 8, null) || '{"minutes": 90}', true) || ' ' || pg_temp.both('long'), 'saved scheduled 8.0 | scheduled 8.0-9.5 06', 'nobody has taken it yet, and it lasts 90 minutes');

-- ---- a clash ----
select is(pg_temp.save(5, pg_temp.i('c2'), pg_temp.c('c2', 4.5, 8), true), 'clash 1', 'the Account Manager is on the C1 then: nothing is saved');
select is(pg_temp.made() || ' ' || (select count(*) from public.calls where id = pg_temp.i('c2')), '2 0', 'no call and no meeting');
select is(pg_temp.save(5, pg_temp.i('c2'), pg_temp.c('c2', 4.5, 8), true, 'Only then'), 'clash 1', 'a reason for a clash that was not shown does not count');
select is(pg_temp.save(5, pg_temp.i('c2'), pg_temp.c('c2', 4.5, 8), true, 'Only then', pg_temp.seen(5, pg_temp.i('c2'), pg_temp.c('c2', 4.5, 8), true)), 'saved', 'shown, and with a reason: saved');
select is((select m.conflict_reason from public.meetings m join public.calls c on c.meeting_id = m.id where c.id = pg_temp.i('c2')), 'Only then', 'the meeting keeps the reason');

-- ---- who may not ----
select is(pg_temp.save(6, pg_temp.i('x1'), pg_temp.c('c1', 12, 6, 'E'), true) ~ '^42501', true, 'not on another executive''s deal');
select is((select string_agg(n || ' ' || left(pg_temp.save(n, pg_temp.i('x2'), pg_temp.c('c1', 12, 8), true), 5), ', ' order by n) from unnest(array[3, 9, 10, 11, 12, 13]) n),
  '3 42501, 9 42501, 10 42501, 11 42501, 12 42501, 13 42501', 'nor whoever may not write calls on a deal');
select is(pg_temp.made(), 3::bigint, 'and no meeting is left behind');
select is(pg_temp.save(10, pg_temp.i('c1'), '{"status": "cancelled"}'), 'refused', 'an employee changes no call');
select is(split_part(pg_temp.act(6, format('update public.calls set meeting_id = (select meeting_id from public.calls where id = %L) where id = %L', pg_temp.i('c2'), pg_temp.i('past'))), ' ', 1), '42501', 'nobody ties a call to a meeting by hand');
select is(split_part(pg_temp.act(6, format('insert into public.calls (opportunity_id, kind, scheduled_at, meeting_id) select %L, ''c1'', now(), meeting_id from public.calls where id = %L', pg_temp.i('D'), pg_temp.i('c1'))), ' ', 1), '42501', 'nor with a new call');
select is(pg_temp.act(6, format('select private.link_call_meeting(%L, (select meeting_id from public.calls where id = %L))', pg_temp.i('past'), pg_temp.i('c1'))), '42501 You cannot plan this call.', 'one meeting is never the meeting of two calls');
select is(pg_temp.act(10, format('select count(*) from private.call_meeting(%L)', pg_temp.i('c1')), true), '0', 'who is on the meeting is not told to whoever may not change the call');
select is(has_function_privilege('anon', 'public.save_call(uuid, jsonb, timestamptz, text, jsonb)', 'execute'), false, 'anon does not run it');

-- ---- the call moves its meeting ----
select is(pg_temp.save(8, pg_temp.i('c1'), jsonb_build_object('status', 'rescheduled', 'scheduled_at', pg_temp.at(6))) || ' ' || pg_temp.both('c1'),
  'saved rescheduled 6.0 | scheduled 6.0-7.0 06,08', 'the Account Manager moves the call: the meeting of the Sales executive moves too');
select is(pg_temp.made(), 3::bigint, 'it is the same meeting');
select is((select count(*)::int from public.notifications n join public.calls c on c.meeting_id = n.record_id where c.id = pg_temp.i('c1') and n.title like 'Moved: %' and n.recipient_id = pg_temp.p(6)), 1, 'who is on it is told');
select is(pg_temp.save(8, pg_temp.i('c1'), jsonb_build_object('scheduled_at', pg_temp.at(6.5))), 'saved', 'half an hour later: its own meeting is no clash');
select is(pg_temp.save(8, pg_temp.i('c1'), jsonb_build_object('scheduled_at', pg_temp.at(5))) || ' ' || pg_temp.both('c1'), 'clash 1 rescheduled 6.5 | scheduled 6.5-7.5 06,08', 'onto the C2: not saved');
select is(pg_temp.save(8, pg_temp.i('c1'), jsonb_build_object('scheduled_at', pg_temp.at(5)), false, 'Short one', pg_temp.seen(8, pg_temp.i('c1'), jsonb_build_object('scheduled_at', pg_temp.at(5))))
  || ' ' || pg_temp.reason('c1'), 'saved Short one', 'with a reason it is, and the meeting has it');
select is(pg_temp.save(8, pg_temp.i('c1'), jsonb_build_object('scheduled_at', pg_temp.at(10))) || ' ' || pg_temp.reason('c1'), 'saved none', 'moved to a free hour: no reason is left');
select is(pg_temp.act(8, format('select public.save_call(%L, ''{"decisions": "x"}'', now() - interval ''1 day'')', pg_temp.i('c1')), true), '{"saved": false}', 'an old form saves nothing');

-- ---- taken by someone else ----
select is(pg_temp.act(5, format('update public.calls set owner_id = %L where id = %L', pg_temp.p(5), pg_temp.i('long'))) || ' ' || pg_temp.both('long'), 'ok 1 scheduled 8.0 | scheduled 8.0-9.5 05,06', 'taken with one press: on the meeting');
select is((select mp.response::text from public.meeting_participants mp join public.calls c on c.meeting_id = mp.meeting_id where c.id = pg_temp.i('long') and mp.person_id = pg_temp.p(5)), 'accepted', 'and coming');
select is(pg_temp.save(5, pg_temp.i('long'), jsonb_build_object('owner_id', pg_temp.p(9))) || ' ' || pg_temp.both('long'), 'saved scheduled 8.0 | scheduled 8.0-9.5 06,09', 'handed to a Team Lead: the one before is off it');
select is(pg_temp.save(5, pg_temp.i('long'), jsonb_build_object('owner_id', pg_temp.p(6))) || ' ' || pg_temp.both('long'), 'saved scheduled 8.0 | scheduled 8.0-9.5 06', 'to whoever planned it');
select is(pg_temp.save(5, pg_temp.i('long'), jsonb_build_object('owner_id', pg_temp.p(8), 'scheduled_at', pg_temp.at(4.5))), 'clash 1', 'another person at another time: their clash counts');

-- ---- the meeting moves its call ----
select is(pg_temp.act(6, format('update public.meetings set starts_at = %L, ends_at = %L where id = (select meeting_id from public.calls where id = %L)', pg_temp.at(20), pg_temp.at(21), pg_temp.i('c1'))) || ' ' || pg_temp.both('c1'),
  'ok 1 rescheduled 20.0 | scheduled 20.0-21.0 06,08', 'moved in the calendar: the call follows');
select is(pg_temp.act(6, format('update public.meetings set kind = ''internal'' where id = (select meeting_id from public.calls where id = %L)', pg_temp.i('c1'))) ~ 'keeps its kind and its deal', true, 'it stays a client call');
select is(pg_temp.act(6, format('update public.meetings set opportunity_id = null where id = (select meeting_id from public.calls where id = %L)', pg_temp.i('c1'))) ~ 'keeps its kind and its deal', true, 'on its deal');
select is(pg_temp.act(6, format('update public.meetings set status = ''cancelled'' where id = (select meeting_id from public.calls where id = %L)', pg_temp.i('c1'))) || ' ' || pg_temp.both('c1'),
  'ok 1 cancelled 20.0 | cancelled 20.0-21.0 06,08', 'cancelled in the calendar: so is the call');
select is(pg_temp.save(8, pg_temp.i('c1'), jsonb_build_object('status', 'scheduled', 'scheduled_at', pg_temp.at(22))) || ' ' || pg_temp.both('c1') || ' ' || pg_temp.made(),
  'saved scheduled 22.0 | scheduled 22.0-23.0 08 4', 'planned anew: a new meeting, as a cancelled one is final');

-- ---- cancelled, held ----
select is(pg_temp.save(5, pg_temp.i('c2'), '{"status": "cancelled"}') || ' ' || pg_temp.both('c2'), 'saved cancelled 4.5 | cancelled 4.5-5.5 05,08', 'the call is cancelled: so is the meeting');
select is(pg_temp.save(8, pg_temp.i('c1'), jsonb_build_object('status', 'completed', 'held_at', now())) || ' ' || pg_temp.both('c1'), 'saved completed 22.0 | cancelled 22.0-23.0 08', 'held before its time: that time is free again, and the call stays held');
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, opportunity_id) values (pg_temp.i('m'), 'client_call', 'Running', now() - interval '30 minutes', now() + interval '30 minutes', pg_temp.p(6), pg_temp.i('D'));
insert into public.calls (id, opportunity_id, kind, scheduled_at, owner_id, meeting_id) values (pg_temp.i('now'), pg_temp.i('D'), 'negotiation', now() - interval '30 minutes', pg_temp.p(6), pg_temp.i('m'));
select is(pg_temp.save(6, pg_temp.i('now'), jsonb_build_object('status', 'no_show')) || ' ' || pg_temp.state('m'), 'saved scheduled', 'nobody came: the meeting is left as it is');
select is(pg_temp.save(6, pg_temp.i('now'), jsonb_build_object('status', 'completed', 'held_at', now())) || ' ' || pg_temp.state('m'), 'saved done', 'held in its time: done');

-- ---- account reviews: a client without a deal ----
insert into public.contracts (id, brand_id, pricing_model, status, start_on, end_on, monthly_fee) values (pg_temp.i('K'), pg_temp.i('B'), 'retainer', 'active', current_date - 345, current_date + 20, 5000000);
create function pg_temp.due() returns bigint language sql volatile as $$ select count(*) from alerts.rule_renewal_due(now() + interval '1 day') r where r.record_id = pg_temp.i('K') $$;
create function pg_temp.review(p_status text, p_when timestamptz, p_held timestamptz, p_notes text) returns jsonb language sql stable as $$
  select jsonb_build_object('brand_id', pg_temp.i('B'), 'kind', 'account_review', 'status', p_status, 'scheduled_at', p_when, 'held_at', p_held,
                            'owner_id', pg_temp.p(8), 'notes', case when p_notes is not null then jsonb_build_object('summary', p_notes) end) $$;
select is(pg_temp.due(), 1::bigint, 'the renewal alert is due');
select is(pg_temp.save(8, pg_temp.i('r1'), pg_temp.review('completed', pg_temp.at(30), pg_temp.at(30), 'All well'), true), 'P0001 This review is still to come, so it is planned, not held.', 'a review in the future is not held');
select is(pg_temp.save(8, pg_temp.i('r1'), pg_temp.review('completed', now(), null, 'All well'), true), 'P0001 Add when the review was held.', 'nor one without a day');
select is(pg_temp.save(8, pg_temp.i('r1'), pg_temp.review('scheduled', pg_temp.at(30), null, null), true) || ' ' || pg_temp.both('r1') || ' ' || pg_temp.due(), 'saved scheduled 30.0 | scheduled 30.0-31.0 08 1', 'it is planned, with a meeting, and the alert stays');
select is((select title from public.meetings m join public.calls c on c.meeting_id = m.id where c.id = pg_temp.i('r1')), 'Account review: P5 loaded client', 'named for the client');
select is(pg_temp.save(8, pg_temp.i('r2'), pg_temp.review('completed', now() - interval '1 hour', now() - interval '1 hour', 'All well'), true) || ' ' || pg_temp.due(), 'saved 0', 'held: the alert is cleared');
select is((select next_review_on from public.brands where id = pg_temp.i('B')), ((now() - interval '1 hour') at time zone 'Asia/Kolkata' + interval '3 months')::date, 'and the next review is three months later');
select is((select notes_complete from public.calls where id = pg_temp.i('r2')), true, 'its form is complete, so no alert asks for the notes');
select is((select string_agg(n || ' ' || left(pg_temp.save(n, pg_temp.i('r3'), pg_temp.review('completed', now(), now(), 'x'), true), 5), ', ' order by n) from unnest(array[6, 7, 9, 10, 11, 13]) n),
  '6 42501, 7 42501, 9 42501, 10 42501, 11 42501, 13 42501', 'who may not edit the brand records no review');
select is((select string_agg(n || ' ' || pg_temp.save(n, pg_temp.i('q' || n), pg_temp.review('completed', now(), now(), 'x'), true), ', ' order by n) from unnest(array[1, 2, 5]) n), '1 saved, 2 saved, 5 saved', 'the Founder, the Business Head and the Head of Sales may, as before');
select * from finish();
rollback;

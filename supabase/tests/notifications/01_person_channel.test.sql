-- P1-T11: the private Realtime channel per person, person:<uuid> (11b_realtime_person).
-- Who may receive on it (RLS on realtime.messages), that nobody may send on it, and that writes to
-- notifications, thread_messages and threads leave a content-free hint for the right people only.
-- The hint rows land in realtime.messages, a table partitioned by day by the Realtime server; the
-- behaviour checks (section C) need a partition for today and are skipped without one.
begin;
select plan(28);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- Bharat (Business Head) raises remarks; Esha (Head of Sales) and Isha (Team Lead) receive; Jai has no part.
create function pg_temp.p(n text) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-0000000000' || n)::uuid $$;

-- Runs q as person p (role authenticated, claims without a session_id), returns 'ok', the row count
-- for a select, or the SQLSTATE of an error.
create function pg_temp.as_person(p uuid, q text, p_topic text default null) returns text
  language plpgsql as $$
declare
  res text;
  n bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  if p_topic is not null then
    perform set_config('realtime.topic', p_topic, true);
  end if;
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := n::text;
  exception when others then
    res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('realtime.topic', '', true);
  return res;
end $$;

create function pg_temp.joins(p uuid, topic text) returns boolean language plpgsql as $$
declare
  v boolean;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  v := public.can_join_person_topic(topic);
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;

-- ---- A. shape ----------------------------------------------------------------------------------------
select is(
  (select array[p.prosecdef::text, p.provolatile::text, array_to_string(p.proconfig, ',')]
   from pg_proc p where p.oid = 'public.can_join_person_topic(text)'::regprocedure),
  array['true', 's', 'search_path=public, pg_temp'],
  'can_join_person_topic: security definer, stable, search_path = public, pg_temp');
select ok(not has_function_privilege('anon', 'public.can_join_person_topic(text)', 'EXECUTE')
          and has_function_privilege('authenticated', 'public.can_join_person_topic(text)', 'EXECUTE'),
  'can_join_person_topic: authenticated may run it (the policy does), anon may not');
select ok(not has_function_privilege('authenticated', 'private.person_hint(uuid[], text)', 'EXECUTE')
          and not has_function_privilege('anon', 'private.person_hint(uuid[], text)', 'EXECUTE'),
  'private.person_hint: nobody but its owner sends hints');
select results_eq(
  $$ select p.policyname::text collate "default", p.cmd::text collate "default", p.roles::text collate "default",
            p.permissive::text collate "default"
     from pg_policies p where p.schemaname = 'realtime' and p.tablename = 'messages'
       and (p.policyname like 'person%' or coalesce(p.qual, '') || coalesce(p.with_check, '') ~ 'can_join_person_topic')
     order by 1 $$,
  $$ values ('person_topic_select', 'SELECT', '{authenticated}', 'PERMISSIVE') $$,
  'realtime.messages: one receive policy for person topics, none to send, update or delete them');
select ok(
  (select p.qual ~ 'can_join_person_topic' and p.qual ~ 'topic\(\)' and p.qual ~ '''broadcast''' and p.qual !~ 'presence'
   from pg_policies p where p.schemaname = 'realtime' and p.policyname = 'person_topic_select'),
  'person_topic_select: Broadcast only, the topic checked with can_join_person_topic(realtime.topic())');
select results_eq(
  $$ select (c.relname || '.' || tg.tgname || ' ' || tg.tgtype || ' -> ' || pr.pronamespace::regnamespace || '.' || pr.proname) collate "default"
     from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join pg_proc pr on pr.oid = tg.tgfoid
     where not tg.tgisinternal and tg.tgname like '%realtime\_hint%' order by 1 $$,
  $$ values ('chat_members.chat_members_realtime_hint_insert 4 -> private.hint_chat_members'),
            ('chat_members.chat_members_realtime_hint_update 16 -> private.hint_chat_members'),
            ('chat_messages.chat_messages_realtime_hint_insert 4 -> private.hint_chat_messages'),
            ('chat_messages.chat_messages_realtime_hint_update 16 -> private.hint_chat_messages'),
            ('notifications.notifications_realtime_hint_insert 4 -> private.hint_notifications_insert'),
            ('notifications.notifications_realtime_hint_update 16 -> private.hint_notifications_update'),
            ('thread_messages.thread_messages_realtime_hint 4 -> private.hint_thread_messages_insert'),
            ('thread_messages.thread_messages_realtime_hint_update 16 -> private.hint_thread_messages_insert'),
            ('threads.threads_realtime_hint 16 -> private.hint_threads_update') $$,
  'hint triggers: after insert or update, once per statement (tgtype 4 and 16)');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'private'::regnamespace and p.proname like 'hint\_%'
       and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')
            or not p.prosecdef or p.proconfig is distinct from array['search_path=public, pg_temp']) $$,
  'the hint trigger functions: definer, search_path set, executable by nobody but their owner');

-- ---- B. who may join -----------------------------------------------------------------------------------
select ok(pg_temp.joins(pg_temp.p('05'), 'person:' || pg_temp.p('05')), 'Esha may join person:<Esha>');
select ok(not pg_temp.joins(pg_temp.p('05'), 'person:' || pg_temp.p('09')), 'Esha may not join person:<Isha>');
select ok(not pg_temp.joins(pg_temp.p('02'), 'person:' || pg_temp.p('05')),
  'the Business Head may not join person:<Esha> either (no role sees another person''s channel)');
select ok(not (pg_temp.joins(pg_temp.p('05'), upper('person:' || pg_temp.p('05')))
               or pg_temp.joins(pg_temp.p('05'), 'PERSON:' || pg_temp.p('05'))
               or pg_temp.joins(pg_temp.p('05'), 'person:' || pg_temp.p('05') || ':x')
               or pg_temp.joins(pg_temp.p('05'), ' person:' || pg_temp.p('05'))
               or pg_temp.joins(pg_temp.p('05'), 'person:')
               or pg_temp.joins(pg_temp.p('05'), null)
               or pg_temp.joins(pg_temp.p('05'), 'thread:' || pg_temp.p('05'))),
  'only the exact lower-case topic: other spellings, suffixes, empty, null and thread topics are refused');
select ok(not public.can_join_person_topic('person:' || pg_temp.p('05')), 'signed out: refused');
update public.people set employment_status = 'exited' where id = pg_temp.p('10');
select ok(not pg_temp.joins(pg_temp.p('10'), 'person:' || pg_temp.p('10')), 'an exited person: refused');
select ok(not public.can_use_realtime_topic('person:' || pg_temp.p('05')),
  'can_use_realtime_topic (thread topics, the send policy) refuses person topics');

-- Nobody may send on a person channel, their own included (no insert policy lets it through).
select is(pg_temp.as_person(pg_temp.p('05'),
  $q$ insert into realtime.messages (topic, extension, event, payload, private)
      values ('person:a0000000-0000-4000-8000-000000000005', 'broadcast', 'changed', '{"what":"notifications"}', true) $q$,
  'person:' || pg_temp.p('05')),
  '42501', 'Esha cannot send on her own channel');
select is(pg_temp.as_person(pg_temp.p('02'),
  $q$ insert into realtime.messages (topic, extension, event, payload, private)
      values ('person:a0000000-0000-4000-8000-000000000005', 'broadcast', 'changed', '{"what":"notifications"}', true) $q$,
  'person:' || pg_temp.p('05')),
  '42501', 'the Business Head cannot send on Esha''s channel');

-- ---- C. hints ---------------------------------------------------------------------------------------------
-- Hints can land when realtime.send exists and realtime.messages takes a row for today: a plain table,
-- or a partitioned one with today's partition.
create temp table today_partition on commit drop as
  select to_regprocedure('realtime.send(jsonb, text, text, boolean)') is not null
     and ((select c.relkind from pg_class c where c.oid = 'realtime.messages'::regclass) <> 'p'
          or exists (select 1 from pg_inherits i join pg_class c on c.oid = i.inhrelid
                     where i.inhparent = 'realtime.messages'::regclass
                       and pg_get_expr(c.relpartbound, c.oid) like '%' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD') || ' 00:00:00'') TO%')) as ok;
grant select on today_partition to authenticated;

create function pg_temp.hints(p uuid) returns bigint language sql as $$
  select count(*) from realtime.messages m where m.topic = 'person:' || p::text and m.event = 'changed' $$;

select skip('no realtime.messages partition for today: the Realtime server has not created it', 10)
where not (select ok from today_partition);

-- C1. A notification for Esha: one hint for Esha, none for anyone else. The caller's realtime.topic is kept.
create temp table c1 on commit drop as select pg_temp.hints(pg_temp.p('05')) as esha, pg_temp.hints(pg_temp.p('09')) as isha;
select set_config('realtime.topic', 'thread:keep-me', true);
insert into public.notifications (id, recipient_id, kind, reason, title, body, link_path, priority)
values ('11b00000-0000-4000-8000-000000000001', pg_temp.p('05'), 'welcome', 'assigned',
        'Fixture title that must not travel', 'Fixture body that must not travel', '/', 'normal'),
       ('11b00000-0000-4000-8000-000000000002', pg_temp.p('05'), 'welcome', 'assigned', 'Second fixture', null, '/', 'normal');

select is(pg_temp.hints(pg_temp.p('05')) - (select esha from c1), 1::bigint,
  'two notifications for Esha in one statement: one hint on person:<Esha>')
where (select ok from today_partition);
select is(pg_temp.hints(pg_temp.p('09')) - (select isha from c1), 0::bigint, 'nothing on person:<Isha>')
where (select ok from today_partition);
select is(current_setting('realtime.topic', true), 'thread:keep-me',
  'the caller''s realtime.topic is put back after the hint')
where (select ok from today_partition);
select is(
  (select array_agg(distinct k order by k) from realtime.messages m, jsonb_object_keys(m.payload) k
   where m.topic = 'person:' || pg_temp.p('05')),
  array['id', 'what'],
  'the hint carries only "what" (and the id realtime.send adds): no title, body, record or person')
where (select ok from today_partition);
select ok(not exists (select 1 from realtime.messages m where m.payload::text ~ 'Fixture'),
  'no notification text reaches realtime.messages')
where (select ok from today_partition);

-- Esha receives her hint under RLS with her topic; Isha with Esha's topic sees nothing.
select ok(pg_temp.as_person(pg_temp.p('05'), 'select 1 from realtime.messages', 'person:' || pg_temp.p('05'))::int >= 1,
  'Esha, on person:<Esha>, can read her hints (what the Realtime server checks before delivering)')
where (select ok from today_partition);
select is(pg_temp.as_person(pg_temp.p('09'), 'select 1 from realtime.messages', 'person:' || pg_temp.p('05')),
  '0', 'Isha, asking for person:<Esha>, reads nothing')
where (select ok from today_partition);

-- C2. Dispatch's delivery columns send nothing; the read state does.
create temp table c2 on commit drop as select pg_temp.hints(pg_temp.p('05')) as esha;
update public.notifications set push_state = 'skipped', push_detail = 'no_device'
where id = '11b00000-0000-4000-8000-000000000001';
select is(pg_temp.hints(pg_temp.p('05')) - (select esha from c2), 0::bigint,
  'an update of the delivery columns only (dispatch) sends no hint')
where (select ok from today_partition);
select is(pg_temp.as_person(pg_temp.p('05'),
  $q$ update public.notifications set seen_at = now() where id = '11b00000-0000-4000-8000-000000000001' $q$), '1',
  'Esha marks her notification seen (column grant, own row)');
select is(pg_temp.hints(pg_temp.p('05')) - (select esha from c2), 1::bigint,
  'her read-state change sends one hint, so her other tabs follow')
where (select ok from today_partition);

-- C3. A reply on a remark: a "remarks" hint for each participant.
create temp table c3 on commit drop as select pg_temp.hints(pg_temp.p('05')) as esha, pg_temp.hints(pg_temp.p('12')) as lokesh;
select is(pg_temp.as_person(pg_temp.p('02'), $q$
  select public.start_thread(p_record_type => 'brand', p_record_id => 'b0000000-0000-4000-8000-000000000005',
    p_page_key => 'brands', p_anchor => null, p_type => 'instruction', p_body => 'Fixture remark for the hint test',
    p_assignee_id => 'a0000000-0000-4000-8000-000000000005') $q$), '1',
  'Bharat starts an instruction to Esha on Placeholder Fitness');
select ok(
  (select count(*) from realtime.messages m
   where m.topic = 'person:' || pg_temp.p('05') and m.payload ->> 'what' = 'remarks') >= 1
  and pg_temp.hints(pg_temp.p('12')) = (select lokesh from c3),
  'Esha (a participant) gets a remarks hint; Lokesh (not in it) gets none')
where (select ok from today_partition);

select * from finish();
rollback;

-- P5-CHAT, round 2: what the independent check of the chats found (orchestration/reports/P5-CHAT-review.md, by its numbers).
-- A group of Esha (Head of Sales, its owner), Harish (Account Manager, who muted it) and Jai (Employee).
begin;
select plan(26);

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n text) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-0000000000' || n)::uuid $$;
-- The same, kept: 'ok' or the error with its words.
create function pg_temp.act(p uuid, q text) returns text language plpgsql as $$
declare res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute q; exception when others then res := sqlstate || ': ' || sqlerrm; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- One value as person p.
create function pg_temp.ask(p uuid, q text) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin execute q into res; exception when others then res := sqlstate || ': ' || sqlerrm; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

insert into public.push_subscriptions (person_id, endpoint, p256dh, auth)
select pg_temp.p(n), 'https://fcm.googleapis.com/fcm/send/look-' || n, 'k', 'a' from unnest('{06,08,10}'::text[]) n;
create temp table c as select pg_temp.ask(pg_temp.p('05'), format('select public.start_group_chat(''Plan'', array[%L, %L]::uuid[])', pg_temp.p('08'), pg_temp.p('10')))::uuid as id;
create function pg_temp.id() returns uuid language sql stable security definer as $$ select id from pg_temp.c $$;
create function pg_temp.say(p uuid, body text) returns text language sql as $$
  select pg_temp.act(p, format('insert into public.chat_messages (chat_id, body) values (%L, %L)', pg_temp.id(), body)) $$;
create function pg_temp.name_in(body text, who uuid[]) returns text language sql as $$
  select pg_temp.act(pg_temp.p('05'), format('update public.chat_messages set body = body || ''.'', mentions = %L where chat_id = %L and body like %L', who, pg_temp.id(), body || '%')) $$;
create function pg_temp.mentions(who text) returns int language sql as $$
  select count(*)::int from public.notifications where recipient_id = pg_temp.p(who) and kind = 'chat_mention' $$;
select is(pg_temp.act(pg_temp.p('08'), format('update public.chat_members set muted = true where chat_id = %L', pg_temp.id())), 'ok', '(Harish mutes the group)');

-- ---- 5. told once of each message --------------------------------------------------------------------
select is(array[pg_temp.say(pg_temp.p('05'), 'first'), pg_temp.name_in('first', array[pg_temp.p('08'), pg_temp.p('10')])], array['ok', 'ok'], 'a correction names both');
select is(array[pg_temp.mentions('08'), pg_temp.mentions('10')], array[1, 0], 'the one who muted the group is told of it; the other one was told of the message before');
select is(array[pg_temp.name_in('first', null), pg_temp.name_in('first', array[pg_temp.p('08')])], array['ok', 'ok'], 'taken out and named again');
select is(pg_temp.mentions('08'), 1, 'is not told again');

-- ---- 3. a late mention is read with its message --------------------------------------------------------
-- In one transaction every time is the same, so the notice is moved to a later moment, as an edit makes it.
select is(pg_temp.act(pg_temp.p('08'), 'select public.mark_chats_read()'), 'ok', 'Harish has read everything');
update public.notifications set read_at = null, created_at = created_at + interval '10 minutes' where recipient_id = pg_temp.p('08') and kind = 'chat_mention';
update public.notifications set read_at = null, created_at = created_at + interval '10 minutes', link_query = 'chat=' || pg_temp.id() || '&msg=' || gen_random_uuid()
where recipient_id = pg_temp.p('10') and kind = 'chat_message' and title like '%wrote in%';
select is(pg_temp.ask(pg_temp.p('08'), 'select unread || '' '' || called from public.my_chats()'), '0 true', 'no message is unread, but he is called');
select is(pg_temp.act(pg_temp.p('08'), format('select public.mark_chats_read(array[%L]::uuid[], (select max(created_at) from public.chat_messages where chat_id = %L))', pg_temp.id(), pg_temp.id())), 'ok', 'he opens the chat');
select is(pg_temp.ask(pg_temp.p('08'), 'select unread || '' '' || called from public.my_chats()'), '0 false', 'that is over');
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.p('08') and read_at is null), 0, 'and so is the notice, in the menu and the bell');
select is(pg_temp.act(pg_temp.p('10'), format('select public.mark_chats_read(array[%L]::uuid[], now())', pg_temp.id())), 'ok', 'Jai reads up to now');
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.p('10') and kind = 'chat_message' and read_at is null), 1, 'a notice of a message he did not see yet stays unread');
update public.notifications set read_at = null where recipient_id = pg_temp.p('08') and kind = 'chat_message';
select is(pg_temp.ask(pg_temp.p('08'), 'select called from public.my_chats()'), 'false', 'in a muted chat only a mention calls');

-- ---- 2. pushes about chats have limits of their own ----------------------------------------------------
create function pg_temp.at() returns timestamptz language sql stable as $$ select (work.local_date(now()) + time '12:00') at time zone 'Asia/Kolkata' $$;
create function pg_temp.sent(n int, typ text, to_who uuid, by_who uuid) returns void language sql as $$
  insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, actor_id, record_type, record_id, created_at, push_state, push_sent_at)
  select coalesce(to_who, pg_temp.p('12')), case typ when 'chat' then 'chat_message' else 'task_assigned' end, 'reply', 'x', '/', 'normal', by_who, typ, gen_random_uuid(),
         pg_temp.at() - interval '10 minutes', 'sent', pg_temp.at() - interval '10 minutes' from generate_series(1, n) $$;
create function pg_temp.next(typ text) returns text language plpgsql as $$
declare n public.notifications; r record;
begin
  insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, actor_id, record_type, record_id, created_at)
  values (pg_temp.p('10'), case typ when 'chat' then 'chat_message' else 'task_assigned' end, 'reply', 'x', '/', 'normal', pg_temp.p('05'), typ,
          case typ when 'chat' then pg_temp.id() else 'd0000000-0000-4000-8000-000000000001' end, pg_temp.at() - interval '1 minute') returning * into n;
  select * into r from delivery.plan(n, 'push', pg_temp.at());
  delete from public.notifications where id = n.id;
  return concat_ws(' ', r.o_action, r.o_detail);
end $$;
-- Tried and taken back, so each case stands alone: what goes next about a chat, and about a task.
create function pg_temp.after(variadic q text[]) returns text language plpgsql as $$
declare x text; res text;
begin
  begin
    foreach x in array q loop execute x; end loop;
    raise exception using errcode = 'XT003', message = pg_temp.next('chat') || ' | ' || pg_temp.next('task');
  exception when sqlstate 'XT003' then res := sqlerrm;
  end;
  return res;
end $$;
select is(pg_temp.after('select 1'), 'send | send', 'nothing was sent yet: both go');
select is(pg_temp.after($$ select pg_temp.sent(120, 'chat', null, pg_temp.p('05')) $$), 'send | send', '120 pushes of a group: the same person''s remarks and tasks still go, and so does the group');
select is(pg_temp.after($$ select pg_temp.sent(599, 'chat', null, pg_temp.p('05')) $$), 'send | send', '599 too');
select is(pg_temp.after($$ select pg_temp.sent(600, 'chat', null, pg_temp.p('05')) $$), 'skip actor_limited | send', '600 an hour from one person are enough for chats, and for chats only');
select is(pg_temp.after($$ select pg_temp.sent(30, 'chat', pg_temp.p('10'), pg_temp.p('05')) $$), 'skip rate_limited | send', '30 an hour from one to one');
select is(pg_temp.after($$ select pg_temp.sent(29, 'chat', pg_temp.p('10'), pg_temp.p('05')) $$, $$ select pg_temp.sent(31, 'chat', pg_temp.p('10'), pg_temp.p('06')) $$), 'skip rate_limited | send', '60 an hour to one');
select is(pg_temp.after($$ select pg_temp.sent(120, 'task', null, pg_temp.p('05')) $$), 'send | skip actor_limited', 'the limit of everything else is what it was, and leaves chats alone');
select is(pg_temp.after($$ select pg_temp.sent(30, 'task', pg_temp.p('10'), pg_temp.p('05')) $$), 'send | skip rate_limited', 'to one person too');

-- ---- 7. an old form does not write over a newer name ----------------------------------------------------
select is(pg_temp.act(pg_temp.p('05'), format('select public.rename_chat(%L, ''Name A'', ''Plan'')', pg_temp.id())), 'ok', 'renamed');
select is(pg_temp.act(pg_temp.p('05'), format('select public.rename_chat(%L, ''Name B'', ''Plan'')', pg_temp.id())),
  '22023: The group was renamed to Name A meanwhile, so your name was not saved', 'a form from before is refused, and says the name of now');

-- ---- 8. names that show nothing or turn the text around --------------------------------------------------
select is(array(select private.chat_name(n) from unnest(array[E'\u202Eabc\u200B', E'a\u3164b', E'\u0915\u094D\u200D\u0937']) with ordinality u(n, i) order by i),
  array['abc', 'a b', E'\u0915\u094D\u200D\u0937'], 'marks that hide are taken out; the joiner inside a Hindi word stays');
select is(array(select pg_temp.act(pg_temp.p('05'), format('select public.rename_chat(%L, %L, ''Name A'')', pg_temp.id(), n)) from unnest(array[E'\u200B', E'\u3164 \u200D', E'\u202E\u2066']) n),
  array_fill('22023: A group needs a name of 1 to 80 characters'::text, array[3]), 'a name with nothing to see is none');

-- ---- 6. a message that waited behind the removal of its author -------------------------------------------
-- The removal is saved while the message waits for the row of the chat: here a trigger does it at that moment.
create function pg_temp.removed_now() returns trigger language plpgsql as $$ begin
  update public.chat_members set left_at = now() where chat_id = new.id and person_id = pg_temp.p('10'); return new; end $$;
create trigger t before update on public.chats for each row execute function pg_temp.removed_now();
select is(pg_temp.say(pg_temp.p('10'), 'too late'), '42501: This chat is not there, or you are not in it', 'does not land');

select * from finish();
rollback;

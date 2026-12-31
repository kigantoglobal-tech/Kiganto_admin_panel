-- P5-CHAT (Q-51): chats between people. Who is in one reads and writes it; nobody else does, the Founder first.
-- Fixtures: a direct chat of Isha (Team Lead) and Jai (Employee), and the group "Diwali plan" of Esha (Head of Sales, its
-- owner), Harish (Account Manager) and Jai. All 14 roles are asked each time.
begin;
select plan(122);

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n text) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-0000000000' || n)::uuid $$;
create temp table users (n int primary key, who text not null) on commit drop;
insert into users values (1, 'founder'), (2, 'bh'), (3, 'dmh'), (4, 'oh'), (5, 'hos'), (6, 'exec'), (7, 'ops'), (8, 'am'), (9, 'tl'),
                         (10, 'emp'), (11, 'hr'), (12, 'talent'), (13, 'fin'), (14, 'admin');

-- As person p, role authenticated: how many rows q touched, or the SQLSTATE. Undone again.
create function pg_temp.run_as(p uuid, q text) returns text language plpgsql as $$
declare n bigint; res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    raise exception using errcode = 'XT003', message = n::text;
  exception when sqlstate 'XT003' then res := sqlerrm; when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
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
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(pg_temp.p(lpad(u.n::text, 2, '0')), q), ' | ' order by u.n) from pg_temp.users u $$;
create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n $$;
create function pg_temp.everyone(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || v, ' | ' order by u.n) from pg_temp.users u $$;

create temp table c (k text primary key, id uuid) on commit drop;
grant select on c to authenticated;
create function pg_temp.id(k text) returns uuid language sql stable security definer as $$ select c.id from pg_temp.c where c.k = id.k $$;
create function pg_temp.say(p uuid, k text, body text, more text default '') returns text language sql as $$
  select pg_temp.act(p, format('insert into public.chat_messages (chat_id, body%s) values (%L, %L%s)',
    case when more = '' then '' else ', ' || split_part(more, '=', 1) end, pg_temp.id(k), body,
    case when more = '' then '' else ', ' || substr(more, strpos(more, '=') + 1) end)) $$;

-- ---- 1. a direct chat --------------------------------------------------------------------------------
select is(pg_temp.matrix($q$ select public.start_direct_chat(case when public.current_person_id() = 'a0000000-0000-4000-8000-000000000001'
    then 'a0000000-0000-4000-8000-000000000002'::uuid else 'a0000000-0000-4000-8000-000000000001' end) $q$),
  pg_temp.everyone('1'), 'every role may write to anybody: here to the Founder');
insert into c select 'pair', pg_temp.ask(pg_temp.p('09'), 'select public.start_direct_chat(''a0000000-0000-4000-8000-000000000010'')')::uuid;
select is(pg_temp.ask(pg_temp.p('10'), 'select public.start_direct_chat(''a0000000-0000-4000-8000-000000000009'')')::uuid, pg_temp.id('pair'),
  'the other one gets the same chat: one for each pair');
select is((select count(*)::int from public.chats where kind = 'direct'), 1, 'and there is one');
select throws_ok(format($$ insert into public.chats (kind, direct_key) select 'direct', direct_key from public.chats where id = %L $$, pg_temp.id('pair')),
  '23505', null, 'the key holds that also for two at the same moment');
select is(pg_temp.act(pg_temp.p('09'), 'select public.start_direct_chat(''a0000000-0000-4000-8000-000000000009'')'), '22023: Pick a colleague to write to', 'not to oneself');
select matches(pg_temp.act(pg_temp.p('09'), 'select public.start_direct_chat(gen_random_uuid())'), '^42501: Somebody cannot use', 'not to an unknown id');
select is(pg_temp.act(pg_temp.p('09'), format('select public.add_to_chat(%L, array[%L]::uuid[])', pg_temp.id('pair'), pg_temp.p('01'))),
  '22023: A chat of two stays a chat of two. Make a group instead', 'nobody comes into a chat of two');
select is(pg_temp.act(pg_temp.p('09'), format('select public.leave_chat(%L)', pg_temp.id('pair'))),
  '22023: A chat of two stays a chat of two. Make a group instead', 'and nobody leaves it');

update public.chat_members set last_read_at = null where chat_id = pg_temp.id('pair') and person_id = pg_temp.p('10');
select is(pg_temp.run_as(pg_temp.p('10'), 'select 1 from public.my_chats()'), '0', 'an empty chat is not in the list of who was only picked');
select is(pg_temp.act(pg_temp.p('10'), 'select public.mark_chats_read()'), 'ok', '"Mark all read"');
select is(pg_temp.run_as(pg_temp.p('10'), 'select 1 from public.my_chats()'), '0', 'does not bring it in either');
select is(pg_temp.run_as(pg_temp.p('09'), 'select 1 from public.my_chats()'), '1', 'but in that of who opened it');
select is(pg_temp.say(pg_temp.p('09'), 'pair', '  Can you look at the reel?  '), 'ok', 'Isha writes');
select is(pg_temp.ask(pg_temp.p('10'), 'select concat_ws(''|'', name, unread, last_body, last_author, person_role, person_here) from public.my_chats()'),
  'Isha T.|1|Can you look at the reel?|Isha T.|team_lead|t', 'now Jai has it in the list, with one unread');

-- ---- 2. a group --------------------------------------------------------------------------------------
insert into c select 'plan', pg_temp.ask(pg_temp.p('05'), format('select public.start_group_chat(%L, array[%L, %L]::uuid[])', E'  Diwali \n plan ', pg_temp.p('08'), pg_temp.p('10')))::uuid;
select is((select name from public.chats where id = pg_temp.id('plan')), 'Diwali plan', 'a group has its name, trimmed');
select is((select string_agg(p.display_name || ' ' || m.role, ', ' order by p.display_name) from public.chat_members m join public.people p on p.id = m.person_id
           where m.chat_id = pg_temp.id('plan')), 'Esha T. owner, Harish T. member, Jai T. member', 'who made it is the owner');
select is((select body from public.chat_messages where chat_id = pg_temp.id('plan')), 'Esha T. made the group with Harish T. and Jai T.', 'the first line says who made it with whom');
select is(array[
    pg_temp.act(pg_temp.p('05'), format('select public.start_group_chat(''  '', array[%L]::uuid[])', pg_temp.p('08'))),
    pg_temp.act(pg_temp.p('05'), format('select public.start_group_chat(repeat(''x'', 81), array[%L]::uuid[])', pg_temp.p('08'))),
    pg_temp.act(pg_temp.p('05'), format('select public.start_group_chat(''Me'', array[%L]::uuid[])', pg_temp.p('05')))],
  array['22023: A group needs a name of 1 to 80 characters', '22023: A group needs a name of 1 to 80 characters', '22023: A group has 2 to 100 people, with you'],
  'a name of 1 to 80, and somebody besides oneself');
select is(pg_temp.ask(pg_temp.p('08'), 'select unread || kind::text || member_count from public.my_chats()'), '1group3', 'somebody added sees the group as unread before anybody wrote');
select is(pg_temp.say(pg_temp.p('05'), 'plan', 'The secret launch is on 9 November'), 'ok', 'the owner writes');
select is(pg_temp.say(pg_temp.p('08'), 'plan', 'I tell the client'), 'ok', 'a member writes');

-- ---- 3. nobody else ----------------------------------------------------------------------------------
select is(pg_temp.matrix('select 1 from public.chats'), pg_temp.want('0 0 0 0 1 0 0 1 1 2 0 0 0 0'), 'chats: the people in them only');
select is(pg_temp.matrix('select 1 from public.chat_members'), pg_temp.want('0 0 0 0 3 0 0 3 2 5 0 0 0 0'), 'members: the same');
select is(pg_temp.matrix('select id from public.chat_messages'), pg_temp.want('0 0 0 0 3 0 0 3 1 4 0 0 0 0'), 'messages: the same');
select is(pg_temp.matrix('select 1 from public.my_chats()'), pg_temp.want('0 0 0 0 1 0 0 1 1 2 0 0 0 0'), 'the list: the same');
select is(pg_temp.matrix(format('select 1 from public.my_chats(%L)', pg_temp.id('plan'))), pg_temp.want('0 0 0 0 1 0 0 1 0 1 0 0 0 0'), 'one chat by its id: the same');
select is(pg_temp.matrix(format('select 1 from public.chat_people(%L)', pg_temp.id('plan'))), pg_temp.want('0 0 0 0 3 0 0 3 0 3 0 0 0 0'), 'its people: the same');
select is(pg_temp.matrix(format('insert into public.chat_messages (chat_id, body) values (%L, ''x'')', pg_temp.id('plan'))),
  pg_temp.want('42501 42501 42501 42501 1 42501 42501 1 42501 1 42501 42501 42501 42501'), 'writing: the same');
select is(pg_temp.matrix(format('insert into public.chat_messages (chat_id, author_id, body) values (%L, %L, ''x'')', pg_temp.id('plan'), pg_temp.p('08'))),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501 42501'), 'nobody writes in the name of somebody else');
select is(pg_temp.matrix(format('insert into public.chat_members (chat_id, person_id) values (%L, public.current_person_id())', pg_temp.id('plan'))),
  pg_temp.everyone('42501'), 'nobody puts themselves in, the owner neither');
select is(pg_temp.matrix('insert into public.chats (kind, name) values (''group'', ''x'')'), pg_temp.everyone('42501'), 'a chat is made by the functions only');
select is(pg_temp.matrix(format('update public.chat_members set left_at = null, role = ''owner'' where chat_id = %L', pg_temp.id('plan'))), pg_temp.everyone('42501'), 'role and leaving neither');
select is(pg_temp.matrix(format('select public.add_to_chat(%L, array[public.current_person_id(), %L]::uuid[])', pg_temp.id('plan'), pg_temp.p('13'))),
  pg_temp.want('42501 42501 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501'), 'adding: the owner only');
select is(pg_temp.matrix(format('select public.rename_chat(%L, ''Mine'', ''Diwali plan'')', pg_temp.id('plan'))),
  pg_temp.want('42501 42501 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501'), 'naming: the owner only');
select is(pg_temp.matrix(format('select public.remove_from_chat(%L, %L)', pg_temp.id('plan'), pg_temp.p('08'))),
  pg_temp.want('42501 42501 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501'), 'removing: the owner only');
select is(pg_temp.matrix(format('select public.hand_over_chat(%L, %L)', pg_temp.id('plan'), pg_temp.p('10'))),
  pg_temp.want('42501 42501 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501'), 'handing over: the owner only');
select is(pg_temp.act(pg_temp.p('01'), format('select public.rename_chat(%L, ''x'', null)', pg_temp.id('plan'))),
  pg_temp.act(pg_temp.p('01'), 'select public.rename_chat(gen_random_uuid(), ''x'', null)'), 'a chat that is not mine and one that is not there: the same words');
select is(pg_temp.matrix(format('select 1 where public.can_use_realtime_topic(''chat:%s'') or public.can_use_realtime_topic(''thread:%s'') or public.can_join_person_topic(''person:%s'')',
    pg_temp.id('plan'), pg_temp.id('plan'), pg_temp.id('plan'))), pg_temp.everyone('0'), 'no live channel of a chat, for anybody');
select is(pg_temp.matrix(format('select 1 where public.can_see_record(''chat'', %L) or public.can_see_thread_record(''chat'', %L, null)', pg_temp.id('plan'), pg_temp.id('plan'))),
  pg_temp.everyone('0'), 'a chat is no record: no remark, badge or digest line can stand on one');
select is(pg_temp.matrix(format('insert into public.threads (record_type, record_id, page_key, type) values (''chat'', %L, ''inbox'', ''note'')', pg_temp.id('plan'))),
  pg_temp.everyone('22023'), 'and none is written on one');
select is(pg_temp.matrix('select removed_content from public.chat_messages'), pg_temp.everyone('42501'), 'what a removed message said: nobody signed in');
select is(pg_temp.matrix('select last_read_at from public.chat_members') || pg_temp.matrix('select muted from public.chat_members'), pg_temp.everyone('42501') || pg_temp.everyone('42501'),
  'who read or muted what: not even the people in the chat');
select ok(not has_table_privilege('service_role', 'public.chat_messages', 'select') and not has_table_privilege('service_role', 'public.chat_members', 'select')
          and not has_table_privilege('service_role', 'public.chats', 'select') and not has_table_privilege('anon', 'public.chat_messages', 'select'),
  'the service role and the signed out have nothing on them');
select is((select count(*)::int from public.audit_log where table_name in ('chats', 'chat_members', 'chat_messages') or before::text ~ 'secret launch' or after::text ~ 'secret launch'),
  0, 'the audit log holds nothing of it');

-- ---- 4. notices --------------------------------------------------------------------------------------
select is((select string_agg(p.display_name || ': ' || n.title || ' (' || n.kind || ')', E'\n' order by p.display_name, n.title) from public.notifications n join public.people p on p.id = n.recipient_id where n.record_type = 'chat'),
  E'Esha T.: Harish T. wrote in Diwali plan (chat_message)\nHarish T.: Esha T. added you to Diwali plan (chat_message)\nHarish T.: Esha T. wrote in Diwali plan (chat_message)\n'
  'Jai T.: Esha T. added you to Diwali plan (chat_message)\nJai T.: Esha T. wrote in Diwali plan (chat_message)\nJai T.: Harish T. wrote in Diwali plan (chat_message)\nJai T.: Isha T. wrote to you (chat_message)',
  'everybody else in the chat is told who wrote, never oneself and never what');
select is((select count(*)::int from public.notifications n where n.record_type = 'chat' and (n.body is not null or n.link_path <> '/inbox' or n.link_query !~ '^chat=')), 0,
  'no notice has a text, and each opens its chat');
select is((select count(distinct n.group_key)::int from public.notifications n where n.recipient_id = pg_temp.p('10') and n.record_id = pg_temp.id('plan')), 1, 'a run of messages is one line');
select is(pg_temp.matrix('select 1 from public.notifications where record_type = ''chat'''), pg_temp.want('0 0 0 0 1 0 0 2 0 4 0 0 0 0'), 'a notice is read by who gets it');

select is(pg_temp.act(pg_temp.p('08'), format('update public.chat_members set muted = true where chat_id = %L', pg_temp.id('plan'))), 'ok', 'Harish mutes the group');
select is((select string_agg(m.person_id::text, ',') from public.chat_members m where m.muted), pg_temp.p('08')::text, 'for himself only');
select is(array[pg_temp.say(pg_temp.p('05'), 'plan', 'Nothing for him'), pg_temp.say(pg_temp.p('05'), 'plan', 'Harish, please', format('mentions=array[%L]::uuid[]', pg_temp.p('08')))],
  array['ok', 'ok'], 'two more messages, the second names him');
select is((select string_agg(n.kind || ' ' || n.priority || ' ' || n.title, ',') from public.notifications n where n.recipient_id = pg_temp.p('08') and n.done_at is null
           and n.title !~ '(added you|wrote)'), 'chat_mention high Esha T. mentioned you in Diwali plan', 'muted: told of the mention only');
select is(pg_temp.say(pg_temp.p('05'), 'plan', 'x', format('mentions=array[%L]::uuid[]', pg_temp.p('01'))), '42501: Not in this chat: Asha T.', 'only people in the chat are mentioned');

-- What goes out: push only, not after muting or leaving.
insert into public.push_subscriptions (person_id, endpoint, p256dh, auth) values
  (pg_temp.p('08'), 'https://fcm.googleapis.com/fcm/send/chat-08', 'k', 'a'), (pg_temp.p('10'), 'https://fcm.googleapis.com/fcm/send/chat-10', 'k', 'a');
insert into public.notification_preferences (person_id, kind, in_app, push, email) values (pg_temp.p('10'), 'chat_message', true, true, true);
create function pg_temp.plan(who text, k text, ch text) returns text language sql as $$
  select string_agg(distinct (x).o_action || coalesce(' ' || (x).o_detail, ''), ',') from (
    select delivery.plan(n, ch, (work.local_date(now()) + time '12:00') at time zone 'Asia/Kolkata') as x from (
      select (jsonb_populate_record(n, jsonb_build_object('created_at', (work.local_date(now()) + time '11:59') at time zone 'Asia/Kolkata', 'group_key', null))).*
      from public.notifications n where n.recipient_id = pg_temp.p(who) and n.kind = k and n.record_type = 'chat') n) y $$;
select is(array[pg_temp.plan('10', 'chat_message', 'push'), pg_temp.plan('10', 'chat_message', 'email'), pg_temp.plan('10', 'chat_message', 'whatsapp')],
  array['send', 'skip off', 'skip off'], 'by push; never by email, also not for who asked for email');
select is(array[pg_temp.plan('08', 'chat_message', 'push'), pg_temp.plan('08', 'chat_mention', 'push')], array['skip muted', 'send'], 'muted since: only the mention still goes');
update public.notifications set push_state = 'failed', push_detail = 'rate_limited', email_state = 'skipped', whatsapp_state = 'skipped' where record_type = 'chat';
select is((select count(*)::int from delivery.held_back(pg_temp.p('10'), now())) + (select count(*)::int from delivery.held_back(pg_temp.p('08'), now())), 0,
  'and what failed or was held back is not in the digest');

-- ---- 5. read and unread -------------------------------------------------------------------------------
update public.chat_members set last_read_at = now() - interval '1 hour' where person_id = pg_temp.p('10');
select is(pg_temp.ask(pg_temp.p('10'), format('select unread from public.my_chats(%L)', pg_temp.id('plan'))), '4', 'four to read, the lines of the group not counted');
select is(pg_temp.act(pg_temp.p('10'), format('select public.mark_chats_read(array[%L]::uuid[], now() - interval ''1 minute'')', pg_temp.id('plan'))), 'ok', 'read up to a moment before them');
select is(pg_temp.ask(pg_temp.p('10'), format('select unread from public.my_chats(%L)', pg_temp.id('plan'))), '4', 'leaves them unread');
select is(pg_temp.ask(pg_temp.p('10'), format('select public.mark_chats_read(array[%L]::uuid[])', pg_temp.id('plan'))), '1', 'opened: read');
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.p('10') and record_id = pg_temp.id('plan') and read_at is null), 0, 'with its notices');
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.p('10') and record_id = pg_temp.id('pair') and read_at is null), 1, 'those of the other chat stay');
select is(pg_temp.ask(pg_temp.p('10'), format('select public.mark_chats_read(array[%L]::uuid[])', pg_temp.id('plan'))), '0', 'a second time writes nothing');
select is(pg_temp.ask(pg_temp.p('10'), format('select public.mark_chat_unread(%L)', pg_temp.id('plan'))), 'true', 'marked unread');
select is(pg_temp.ask(pg_temp.p('10'), format('select unread > 0 from public.my_chats(%L)', pg_temp.id('plan'))), 'true', 'it is');
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.p('10') and record_id = pg_temp.id('plan') and read_at is null), 1, 'and so is its newest notice');
select is(pg_temp.ask(pg_temp.p('01'), format('select public.mark_chat_unread(%L)', pg_temp.id('plan'))), 'false', 'the Founder marks nothing there');
select is(pg_temp.ask(pg_temp.p('10'), 'select public.mark_chats_read()'), '2', 'all at once');
select is((select last_read_at from public.chat_members where chat_id = pg_temp.id('plan') and person_id = pg_temp.p('08')), null, 'only the own reading changes');

-- ---- 6. correct and remove ----------------------------------------------------------------------------
create function pg_temp.msg(b text) returns uuid language sql stable security definer as $$ select id from public.chat_messages where body = b $$;
select is(pg_temp.matrix(format('update public.chat_messages set body = ''y'' where id = %L', pg_temp.msg('I tell the client'))), pg_temp.want('0 0 0 0 0 0 0 1 0 0 0 0 0 0'), 'a message is changed by its author only');
select is(pg_temp.act(pg_temp.p('08'), format('update public.chat_messages set body = ''I tell the client today'', mentions = array[%L]::uuid[] where id = %L', pg_temp.p('10'), pg_temp.msg('I tell the client'))), 'ok', 'Harish corrects his');
select results_eq($$ select original_body, edited_at is not null from public.chat_messages where body = 'I tell the client today' $$, $$ values ('I tell the client'::text, true) $$, 'the first wording stays');
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.p('10') and kind = 'chat_mention'), 0, 'who is named only now, but was told of the message, is not told again');
select is(pg_temp.act(pg_temp.p('08'), format('update public.chat_messages set original_body = ''z'' where id = %L', pg_temp.msg('I tell the client today'))), '42501: permission denied for table chat_messages', 'the first wording is not rewritten');
insert into c select 'gone', pg_temp.msg('I tell the client today');
select is(pg_temp.act(pg_temp.p('08'), format('update public.chat_messages set removed_at = now() where id = %L', pg_temp.id('gone'))), 'ok', 'and removes it');
select results_eq(format('select body, original_body, mentions is null, removed_content ->> ''body'', removed_content ->> ''original_body'' from public.chat_messages where id = %L', pg_temp.id('gone')),
  $$ values (''::text, null::text, true, 'I tell the client today'::text, 'I tell the client'::text) $$, 'nothing of it is left to read in the chat; the database keeps it');
select is((select count(*)::int from public.notifications where link_query like '%' || pg_temp.id('gone') and done_at is null), 0, 'its notices are over');
select is(array[pg_temp.act(pg_temp.p('08'), format('update public.chat_messages set removed_at = null where id = %L', pg_temp.id('gone'))),
                pg_temp.act(pg_temp.p('08'), format('update public.chat_messages set body = ''back'' where id = %L', pg_temp.id('gone')))],
  array['42501: A removed message cannot be changed', '42501: A removed message cannot be changed'], 'it does not come back');
select is(pg_temp.run_as(pg_temp.p('05'), format('update public.chat_messages set body = ''y'' where chat_id = %L and kind = ''system''', pg_temp.id('plan'))), '0', 'the lines of the group are nobody''s to change');
select is(array[pg_temp.say(pg_temp.p('05'), 'plan', '   '), pg_temp.say(pg_temp.p('05'), 'plan', repeat('x', 4001))],
  array['22023: A message has 1 to 4,000 characters', '22023: A message has 1 to 4,000 characters'], 'empty or too long: no');
select is(pg_temp.say(pg_temp.p('05'), 'plan', 'x', format('reply_to_id=%L', (select id from public.chat_messages where chat_id = pg_temp.id('pair') limit 1))),
  '22023: The message this answers is not in this chat', 'an answer quotes a message of the same chat');

-- ---- 7. files ----------------------------------------------------------------------------------------
create function pg_temp.path(k text, n int, f text) returns text language sql stable as $$ select 'chat/' || pg_temp.id(k) || '/0a000000-0000-4000-8000-00000000000' || n || '/' || f $$;
select is(pg_temp.matrix(format('insert into storage.objects (bucket_id, name, owner_id) values (''attachments'', %L, (select auth.uid())::text)', pg_temp.path('plan', 9, 'x.pdf'))),
  pg_temp.want('42501 42501 42501 42501 1 42501 42501 1 42501 1 42501 42501 42501 42501'), 'upload: into the folder of a chat one is in');
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('attachments', pg_temp.path('plan', 1, 'plan.pdf'), pg_temp.p('05')::text, '{"mimetype": "application/pdf", "size": 1234}');
create function pg_temp.att() returns text language sql as $$ select format('attachments=%L::jsonb', jsonb_build_array(jsonb_build_object('name', 'plan.pdf', 'path', pg_temp.path('plan', 1, 'plan.pdf')))) $$;
create function pg_temp.reads() returns text language sql as $$ select pg_temp.matrix('select 1 from storage.objects where name like ''chat/%/plan.pdf''') $$;
create function pg_temp.rows() returns text language sql as $$ select pg_temp.matrix('select 1 from public.attachments where record_type = ''chat''') $$;
select is(pg_temp.matrix(format('insert into public.attachments (record_type, record_id, storage_path, name) values (''chat'', %L, %L, ''plan.pdf'')', pg_temp.id('plan'), pg_temp.path('plan', 1, 'plan.pdf'))),
  pg_temp.want('42501 42501 42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501'), 'attached by who uploaded it');
select is(pg_temp.act(pg_temp.p('05'), format('insert into public.attachments (record_type, record_id, storage_path, name) values (''chat'', %L, %L, ''plan.pdf'')', pg_temp.id('plan'), pg_temp.path('plan', 1, 'plan.pdf'))), 'ok', 'Esha does');
select is(pg_temp.say(pg_temp.p('05'), 'plan', 'The plan', pg_temp.att()), '22023: Upload the file to this chat first', 'not sent before its type is confirmed');
update public.attachments set checked_mime = mime where record_type = 'chat';
select is(array[pg_temp.reads(), pg_temp.rows()], array[pg_temp.want('0 0 0 0 1 0 0 0 0 0 0 0 0 0'), pg_temp.want('0 0 0 0 1 0 0 0 0 0 0 0 0 0')], 'uploaded and not sent: its uploader only');
select is(pg_temp.say(pg_temp.p('10'), 'pair', 'x', pg_temp.att()), '22023: Upload the file to this chat first', 'not sent into another chat');
select is(pg_temp.say(pg_temp.p('05'), 'plan', 'The plan', pg_temp.att()), 'ok', 'sent');
select is(array[pg_temp.reads(), pg_temp.rows()], array[pg_temp.want('0 0 0 0 1 0 0 1 0 1 0 0 0 0'), pg_temp.want('0 0 0 0 1 0 0 1 0 1 0 0 0 0')], 'a sent file: the people in the chat, and no Founder');
create temp table logged on commit drop as select array_agg(l.id) as ids from public.audit_log l where l.table_name = 'attachments' and l.after ->> 'record_type' = 'chat';
grant select on logged to authenticated;
select is(pg_temp.matrix('select l.id from public.audit_log l, logged where l.id = any (logged.ids) union all select i.id from logged, public.audit_images(logged.ids) i'), pg_temp.everyone('0'),
  'the audit log shows its row to nobody');
select ok((select cardinality(ids) > 0 from logged), '(there are such rows)');

-- ---- 8. come and go ------------------------------------------------------------------------------------
select is(pg_temp.ask(pg_temp.p('05'), format('select public.add_to_chat(%L, array[%L, %L]::uuid[])', pg_temp.id('plan'), pg_temp.p('13'), pg_temp.p('08'))), '1', 'Meera comes in; Harish is in already');
select is(pg_temp.run_as(pg_temp.p('13'), format('select id from public.chat_messages where body = ''The secret launch is on 9 November''')), '1', 'she reads what was written before she came');
select is(pg_temp.ask(pg_temp.p('13'), 'select unread from public.my_chats()'), '1', 'which does not count as unread, but the group does');
select is(pg_temp.act(pg_temp.p('05'), format('select public.remove_from_chat(%L, %L)', pg_temp.id('plan'), pg_temp.p('08'))), 'ok', 'Harish is removed');
select is(array[pg_temp.run_as(pg_temp.p('08'), 'select id from public.chat_messages'), pg_temp.run_as(pg_temp.p('08'), 'select 1 from public.chats'), pg_temp.run_as(pg_temp.p('08'), 'select 1 from public.chat_members'),
                pg_temp.run_as(pg_temp.p('08'), 'select 1 from storage.objects where name like ''chat/%'''), pg_temp.run_as(pg_temp.p('08'), 'select 1 from public.my_chats()')],
  array['0', '0', '0', '0', '0'], 'he reads nothing of it any more, his own words and the file neither');
select matches(pg_temp.say(pg_temp.p('08'), 'plan', 'still here?'), '^42501', 'he does not write');
select is(pg_temp.run_as(pg_temp.p('08'), format('update public.chat_messages set body = ''x'' where author_id = %L', pg_temp.p('08'))), '0', 'nor correct');
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.p('08') and record_type = 'chat' and done_at is null), 0, 'his notices are over');
select is(pg_temp.act(pg_temp.p('08'), format('select public.leave_chat(%L)', pg_temp.id('plan'))), '42501: This chat is not there, or you are not in it', 'he cannot even leave it');
select is(pg_temp.ask(pg_temp.p('05'), format('select public.add_to_chat(%L, array[%L]::uuid[])', pg_temp.id('plan'), pg_temp.p('08'))), '1', 'the owner takes him in again');
select is(pg_temp.ask(pg_temp.p('08'), 'select unread || role::text from public.my_chats() c join public.chat_members m on m.chat_id = c.id and m.person_id = public.current_person_id()'), '1member', 'and he is a member as new');
select is(pg_temp.act(pg_temp.p('05'), format('select public.remove_from_chat(%L, %L)', pg_temp.id('plan'), pg_temp.p('05'))), '22023: To go yourself, leave the group', 'one leaves, one does not remove oneself');
select is(pg_temp.act(pg_temp.p('05'), format('select public.hand_over_chat(%L, %L)', pg_temp.id('plan'), pg_temp.p('01'))), '22023: The new owner has to be in the group', 'the owner is somebody in the group');

update public.chat_members set joined_at = joined_at - case person_id when pg_temp.p('10') then interval '2 days' else interval '1 day' end where chat_id = pg_temp.id('plan') and person_id <> pg_temp.p('08');
select is(pg_temp.act(pg_temp.p('05'), format('select public.leave_chat(%L)', pg_temp.id('plan'))), 'ok', 'the owner leaves');
select is((select body from public.chat_messages where chat_id = pg_temp.id('plan') and system_event = 'left'), 'Esha T. left. Jai T. is the owner now.', 'who is longest in it follows');
select is(pg_temp.act(pg_temp.p('10'), format('select public.rename_chat(%L, ''Diwali 2027'', ''Diwali plan'')', pg_temp.id('plan'))), 'ok', 'and has the group');
select is((select string_agg(p.display_name || ' ' || m.role, ', ' order by p.display_name) from public.chat_members m join public.people p on p.id = m.person_id where m.chat_id = pg_temp.id('plan') and m.left_at is null),
  'Harish T. member, Jai T. owner, Meera T. member', 'one owner');

-- ---- 9. who has left the company -----------------------------------------------------------------------
update public.people set employment_status = 'exited' where id = pg_temp.p('10');
select is(array[pg_temp.run_as(pg_temp.p('10'), 'select id from public.chat_messages'), pg_temp.run_as(pg_temp.p('10'), 'select 1 from public.my_chats()'), pg_temp.run_as(pg_temp.p('10'), 'select 1 from public.chats'),
                pg_temp.run_as(pg_temp.p('10'), 'select 1 from storage.objects where name like ''chat/%''')], array['0', '0', '0', '0'], 'has nothing at once');
select matches(pg_temp.say(pg_temp.p('10'), 'plan', 'bye'), '^42501', 'and writes nothing');
select is(pg_temp.ask(pg_temp.p('09'), 'select concat_ws(''|'', name, person_here) from public.my_chats()'), 'Jai T.|f', 'the other one keeps the chat of two');
select is(pg_temp.say(pg_temp.p('09'), 'pair', 'Jai?'), '42501: They have left the company, so nobody can write to them any more', 'but is told that nobody reads it');
select is(pg_temp.act(pg_temp.p('11'), 'select public.start_direct_chat(''a0000000-0000-4000-8000-000000000010'')'), '42501: Jai T. cannot use the panel, so nobody can write to them here', 'nobody starts one with them');
select is(pg_temp.act(pg_temp.p('11'), 'select public.start_group_chat(''x'', array[''a0000000-0000-4000-8000-000000000010'']::uuid[])'), '42501: Jai T. cannot use the panel, so nobody can write to them here', 'nor puts them into a group');
select is(pg_temp.act(pg_temp.p('13'), format('select public.rename_chat(%L, ''Diwali'', ''Diwali 2027'')', pg_temp.id('plan'))), 'ok', 'a group whose owner left the company goes to who is longest in it');
select is(pg_temp.act(pg_temp.p('08'), format('select public.rename_chat(%L, ''x'', null)', pg_temp.id('plan'))), '42501: Only the owner of the group can do this', 'and to nobody else');

-- ---- 10. limits ---------------------------------------------------------------------------------------
do $$ begin for i in 1 .. 40 loop perform pg_temp.say(pg_temp.p('13'), 'plan', 'n' || i); end loop; end $$;
select is(pg_temp.say(pg_temp.p('13'), 'plan', 'one more'), '54000: That was a lot of messages in a minute. Wait a moment, then send it again', '40 messages in a minute are enough');
do $$ begin for i in 1 .. 30 loop perform pg_temp.act(pg_temp.p('13'), 'select public.start_group_chat(''g'', array[''a0000000-0000-4000-8000-000000000008'']::uuid[])'); end loop; end $$;
select is(pg_temp.act(pg_temp.p('13'), 'select public.start_direct_chat(''a0000000-0000-4000-8000-000000000001'')'), '54000: You started 30 chats in 10 minutes. Wait a little, then try again', '30 chats in 10 minutes too');
select is(pg_temp.act(pg_temp.p('08'), format('select public.start_group_chat(''big'', array(select gen_random_uuid() from generate_series(1, 201)))')), '22023: A group has up to 100 people', 'and 100 people');

-- ---- 11. live ------------------------------------------------------------------------------------------
select results_eq($$ select (c.relname || '.' || t.tgname || ' ' || t.tgtype) collate "default" from pg_trigger t join pg_class c on c.oid = t.tgrelid
                     where t.tgname like 'chat%realtime\_hint%' order by 1 $$,
  $$ values ('chat_members.chat_members_realtime_hint_insert 4'), ('chat_members.chat_members_realtime_hint_update 16'),
            ('chat_messages.chat_messages_realtime_hint_insert 4'), ('chat_messages.chat_messages_realtime_hint_update 16') $$, 'one hint for each statement');
select is((select count(*)::int from pg_publication_tables where tablename in ('chats', 'chat_members', 'chat_messages')), 0, 'no row of a chat goes over the live line');
select is((select string_agg(distinct r.x, ',') from pg_proc p, lateral (select p.proname::text x) r where p.pronamespace = 'public'::regnamespace and p.proname ~ 'chat'
           and has_function_privilege('anon', p.oid, 'execute')), null, 'signed out: none of the functions');

select * from finish();
rollback;

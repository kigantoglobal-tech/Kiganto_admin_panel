-- P5 (S-14, A-12): correcting and removing a sent message, reactions and mute (20261227150000). Written through the API as
-- each person. Fictional fixtures, rolled back. The Team Lead (9) asks the Employee (10) on a task; the Account Manager (8)
-- and the Business Head (2) read it, HR (11) does not.
begin;
select plan(84);

create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.x(n int) returns uuid language sql immutable as $$
  select ('d1400000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
-- As that person: how many rows, or the refusal.
create function pg_temp.act(who int, q text) returns text language plpgsql as $$
declare
  res text;
  n bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(who), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := n::text;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.val(who int, q text) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(who), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute q into res;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- Message n of a remark, n minutes after the first one (one transaction has one now()).
create function pg_temp.say(n int, thread int, who int, body text, mentions uuid[] default null, files jsonb default null) returns text language plpgsql as $$
declare res text;
begin
  res := pg_temp.act(who, format('insert into public.thread_messages (id, thread_id, author_id, body, mentions, attachments) values (%L, %L, %L, %L, %L, %L)',
                                 pg_temp.x(n), pg_temp.x(thread), pg_temp.p(who), body, mentions, files));
  update public.thread_messages set created_at = now() - interval '2 hours' + n * interval '1 minute' where id = pg_temp.x(n);
  update public.notifications set created_at = now() + n * interval '1 second' where link_query like '%msg=' || pg_temp.x(n);
  return res;
end $$;
create function pg_temp.ask(thread int, n int, who int, body text, type text default 'instruction', mentions uuid[] default null) returns text language sql as $$
  select pg_temp.act(who, format('insert into public.threads (id, record_type, record_id, page_key, type) values (%L, ''task'', %L, ''tasks'', %L)', pg_temp.x(thread), pg_temp.x(1), type))
      || ' ' || pg_temp.say(n, thread, who, body, mentions) $$;
create function pg_temp.edit(who int, n int, body text, mentions uuid[] default null) returns text language sql as $$
  select pg_temp.act(who, format('update public.thread_messages set body = %L, mentions = %L where id = %L', body, mentions, pg_temp.x(n))) $$;
create function pg_temp.take_back(who int, n int) returns text language sql as $$
  select pg_temp.act(who, format('update public.thread_messages set removed_at = now() where id = %L', pg_temp.x(n))) $$;
create function pg_temp.status(thread int) returns text language sql as $$
  select status::text from public.threads where id = pg_temp.x(thread) $$;
-- What a person was told of a message: kind and preview, "over" when there is nothing to read any more.
create function pg_temp.told(who int, n int) returns text language sql as $$
  select coalesce(string_agg(kind || ' ' || coalesce(body, '-') || case when done_at is not null and read_at is not null and seen_at is not null then ' over' else '' end, ', ' order by kind), 'nothing')
  from public.notifications where recipient_id = pg_temp.p(who) and link_query like '%msg=' || pg_temp.x(n) $$;
-- Volatile, so each sees what the call before it in the same line has done.
create function pg_temp.lines() returns text language sql as $$
  select count(*)::text from public.thread_messages where thread_id = pg_temp.x(20) and system_event = 'edited' $$;
create function pg_temp.notices(who int, k text, thread int) returns text language sql as $$
  select count(*)::text from public.notifications where recipient_id = pg_temp.p(who) and kind = k and thread_id = pg_temp.x(thread) $$;
create function pg_temp.first_wording(n int) returns text language sql as $$ select original_body from public.thread_messages where id = pg_temp.x(n) $$;
-- What the dispatcher would do with the email about a reply.
create function pg_temp.email(n int, at timestamptz default now()) returns text language sql as $$
  select (delivery.plan(n, 'email', at)).o_detail from public.notifications n where n.link_query like '%msg=' || pg_temp.x($1) $$;
create function pg_temp.unread(who int) returns text language sql as $$
  select pg_temp.val(who, format('select unread_for_me::text from public.thread_badges_for(%L)', jsonb_build_array(jsonb_build_object('record_type', 'task', 'record_id', pg_temp.x(1))))) $$;

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
insert into public.tasks (id, key, title, brand_id, department_id, unit_id, assigned_by, assignee_id, status, due_at)
select pg_temp.x(1), 'MC-1', 'MC task', 'b0000000-0000-4000-8000-000000000001', d.id, d.unit_id, pg_temp.p(9), pg_temp.p(10), 'assigned', now() + interval '9 days'
from public.departments d where d.code = 'social_media';

-- ======== correcting ========
select is(pg_temp.ask(20, 21, 9, 'Pause set A'), '1 1', 'the Team Lead gives an instruction');
select is(pg_temp.told(10, 21), 'remark_assigned Pause set A', 'the owner is told');
select is(pg_temp.edit(9, 21, '  Pause set B '), '1', 'nobody has answered: its author corrects it');
select is((select body || '|' || original_body || '|' || (edited_at is not null) from public.thread_messages where id = pg_temp.x(21)), 'Pause set B|Pause set A|true', 'the first wording is kept, and that it was edited');
select is(pg_temp.told(10, 21), 'remark_assigned Pause set B', 'the notice says the new wording; no second notice');
select is(pg_temp.edit(9, 21, 'Pause set C') || pg_temp.first_wording(21), '1Pause set A', 'again: the first wording stays the first');
select is(pg_temp.val(8, format('select original_body from public.thread_messages where id = %L', pg_temp.x(21))), 'Pause set A', 'whoever reads the remark can look at it');
select is((select count(*)::int from public.thread_messages where thread_id = pg_temp.x(20) and system_event = 'edited'), 0, 'the owner has not read it yet: no line in the chat');
select is(pg_temp.val(10, format('select public.mark_threads_read(array[%L::uuid])::text', pg_temp.x(20))) || pg_temp.unread(10), '10', 'the owner reads it');
select is(pg_temp.edit(9, 21, 'Pause set D'), '1', 'corrected after the owner read it');
select is((select body from public.thread_messages where thread_id = pg_temp.x(20) and system_event = 'edited'), 'Isha T. changed the wording of this.', 'a line says so');
update public.thread_messages set created_at = now() + interval '1 second' where thread_id = pg_temp.x(20) and system_event = 'edited';
select is(pg_temp.unread(10), '1', 'which makes it unread for the owner again');
select is(pg_temp.edit(9, 21, 'Pause set E') || pg_temp.lines(), '11', 'one line until they have read it');
select is(pg_temp.told(10, 21), 'remark_assigned Pause set E', 'and still one notice');
select is(array[pg_temp.edit(9, 21, ' '), pg_temp.edit(9, 21, repeat('x', 4001))], array['22023: A message has 1 to 4,000 characters (docs/03 §2)', '22023: A message has 1 to 4,000 characters (docs/03 §2)'], 'an empty or endless text is refused');

-- ======== who may not ========
select is(array[pg_temp.edit(1, 21, 'x'), pg_temp.edit(2, 21, 'x'), pg_temp.edit(8, 21, 'x'), pg_temp.edit(10, 21, 'x'), pg_temp.edit(11, 21, 'x'), pg_temp.edit(14, 21, 'x')],
  array['0', '0', '0', '0', '0', '0'], 'nobody edits another''s message: not the Founder, the Business Head, a reader, its owner, or who cannot read it');
select is(array[pg_temp.take_back(1, 21), pg_temp.take_back(2, 21), pg_temp.take_back(10, 21), pg_temp.take_back(11, 21)], array['0', '0', '0', '0'], 'nor removes it');
select is(pg_temp.act(9, format('update public.thread_messages set body = ''x'' where thread_id = %L and kind = ''system''', pg_temp.x(20))), '0', 'nobody edits a system line, not even in whose name it stands');
select is(pg_temp.act(9, format('update public.thread_messages set removed_at = now() where thread_id = %L and kind = ''system''', pg_temp.x(20))), '0', 'nor removes one');
select is(left(pg_temp.act(9, format('update public.thread_messages set original_body = ''x'' where id = %L', pg_temp.x(21))), 5), '42501', 'nobody writes the first wording');

-- ======== an instruction that was acted on ========
select is(pg_temp.take_back(9, 21), '42501: This message is what the remark asks for. Cancel or resolve the remark first, then remove it (docs/03 §1)', 'what an open remark asks for is not taken away from under it');
select is(pg_temp.say(22, 20, 10, 'Paused') || pg_temp.status(20), '1answered', 'the owner answers');
select is(pg_temp.edit(9, 21, 'Pause set F'), '42501: Somebody has already answered this, so its wording stays. Write a new message instead (docs/03 §1)', 'then the wording stays');
select is(pg_temp.edit(10, 22, 'Paused at 4 pm') || pg_temp.told(9, 22), '1remark_reply Paused at 4 pm', 'the answer itself can be corrected');

-- ======== an answer taken back ========
select is(pg_temp.take_back(10, 22) || pg_temp.status(20), '1open', 'an answer that was taken back is no answer: the reply-by counts again');
select is((select body || '|' || (original_body is null) || (removed_at is not null) from public.thread_messages where id = pg_temp.x(22)), '|truetrue', 'the text and the first wording are gone from the chat');
select is(pg_temp.told(9, 22), 'remark_reply - over', 'its notice is over: no preview, not unread');
select is(pg_temp.email(22, now() + interval '1 minute') in ('read', 'digest_only'), true, 'and nothing of it goes out');
select is((select count(*)::int from delivery.unread_replies(pg_temp.p(9), now() + interval '1 hour')), 0, 'the digest does not list it');
select is(pg_temp.unread(9), '0', 'it is no unread message');
select is(pg_temp.edit(10, 22, 'x'), '42501: A removed message cannot be changed (docs/03 §1)', 'a removed message stays removed');
select is((select count(*) > 0 from public.audit_log where table_name = 'thread_messages' and record_id = pg_temp.x(22) and before ->> 'body' = 'Paused at 4 pm'), true, 'the audit log keeps the text');
select is(array[pg_temp.say(23, 20, 10, 'Done now'), pg_temp.status(20), pg_temp.say(24, 20, 9, 'And set G?'), pg_temp.status(20), pg_temp.take_back(9, 24), pg_temp.status(20)],
  array['1', 'answered', '1', 'open', '1', 'answered'], 'a question back that was taken back: the answer counts again');

-- ======== two replies in a row, the later one taken back before the email went out ========
select is(pg_temp.say(25, 20, 10, 'First') || pg_temp.say(26, 20, 10, 'Second'), '11', 'two replies');
insert into public.notification_preferences (person_id, kind, email) values (pg_temp.p(9), 'remark_reply', true);
select is(pg_temp.email(25), 'grouped', 'the later one speaks for both');
select is(pg_temp.take_back(10, 26) || pg_temp.email(25), '1not_yet', 'taken back: the earlier one goes out itself');

-- ======== mute ========
select is(pg_temp.email(25), 'not_yet', 'an email that waits');
select is(pg_temp.act(9, format('update public.thread_participants set muted = true where thread_id = %L', pg_temp.x(20))), '1', 'the Team Lead mutes the remark: their own row only');
select is(pg_temp.email(25), 'muted', 'it is not sent any more');
select is(pg_temp.say(27, 20, 10, 'Third') || pg_temp.told(9, 27), '1nothing', 'a reply makes no notice');
select is(pg_temp.say(28, 20, 10, 'Look @Isha T.', array[pg_temp.p(9)]) || pg_temp.told(9, 28), '1remark_mention Look @Isha T.', 'a mention does');
select is(pg_temp.act(10, format('update public.threads set status = ''done_check'' where id = %L', pg_temp.x(20)))
  || pg_temp.notices(9, 'remark_done_check', 20), '11', 'and so does "please check"');
select is(pg_temp.ask(30, 31, 2, 'Escalated', 'escalation'), '1 1', 'the Business Head escalates to the Employee');
select is(pg_temp.act(10, format('update public.thread_participants set muted = true where thread_id = %L', pg_temp.x(30)))
  || pg_temp.act(2, format('update public.threads set assignee_id = %L where id = %L', pg_temp.p(9), pg_temp.x(30)))
  || pg_temp.act(2, format('update public.threads set assignee_id = %L where id = %L', pg_temp.p(10), pg_temp.x(30)))
  || pg_temp.notices(10, 'remark_escalation', 30), '1112', 'an escalation given to somebody who muted it comes through');

-- ======== closed ========
select is(pg_temp.act(9, format('update public.threads set status = ''resolved'' where id = %L', pg_temp.x(20))), '1', 'the remark is resolved');
select is(pg_temp.edit(10, 25, 'x'), '42501: This remark is resolved or cancelled, so its messages can no longer be edited (docs/03 §1)', 'nothing in a closed remark is edited');
select is(pg_temp.take_back(9, 21), '1', 'now its first message can be removed');
select is(pg_temp.status(20), 'resolved', 'which changes no status');

-- ======== mentions ========
select is(pg_temp.ask(40, 41, 9, 'For @Karan', 'note'), '1 1', 'a note tells nobody');
select is(pg_temp.edit(9, 41, 'For @Am', array[pg_temp.p(8)]) || pg_temp.told(8, 41), '1remark_mention For @Am', 'somebody named in the correction is told');
select is((select role::text from public.thread_participants where thread_id = pg_temp.x(40) and person_id = pg_temp.p(8)), 'mentioned', 'and is in the remark');
select is(pg_temp.edit(9, 41, 'For nobody') || pg_temp.edit(9, 41, 'For @Am again', array[pg_temp.p(8)]) || pg_temp.notices(8, 'remark_mention', 40), '111', 'taken out and named again: not told twice');
select is(pg_temp.edit(9, 41, 'For @HR', array[pg_temp.p(11)]) ~ '^42501: .* can''t see this record \(docs/03 §1\)$', true, 'nobody is named who cannot see the record');
select is(pg_temp.act(9, format('update public.thread_messages set mentions = %L where id = %L', array[pg_temp.p(2)], pg_temp.x(41))) || pg_temp.told(2, 41), '1nothing', 'nobody is named without a word in the text');
update public.thread_messages set mentions = array[pg_temp.p(11)] where id = pg_temp.x(41);
select is(pg_temp.edit(9, 41, 'For @HR, fixed', array[pg_temp.p(11)]), '1', 'somebody who has lost sight of the record since does not stop a correction');

-- ======== files ========
insert into storage.objects (bucket_id, name, owner_id, metadata)
select 'attachments', 'thread/' || pg_temp.x(40) || '/' || pg_temp.x(n) || '/f.png', pg_temp.p(9)::text, '{"mimetype": "image/png", "size": 12}' from generate_series(51, 52) n;
select is(pg_temp.act(9, format($q$ insert into public.attachments (record_type, record_id, storage_path, name)
    select 'thread', %1$L, 'thread/%1$s/' || i || '/f.png', 'Salaries.png' from unnest(array[%2$L, %3$L]) i $q$, pg_temp.x(40), pg_temp.x(51), pg_temp.x(52))), '2', 'two files');
update public.attachments set checked_mime = mime where record_id = pg_temp.x(40);
create function pg_temp.f(n int) returns jsonb language sql as $$ select jsonb_build_object('name', 'Salaries.png', 'path', 'thread/' || pg_temp.x(40) || '/' || pg_temp.x(n) || '/f.png') $$;
select is(pg_temp.say(42, 40, 9, 'Both', null, jsonb_build_array(pg_temp.f(51), pg_temp.f(52))) || pg_temp.say(43, 40, 9, 'One again', null, jsonb_build_array(pg_temp.f(52))), '11', 'on two messages');
select is(pg_temp.val(8, format('select count(*)::text from storage.objects where name like ''thread/%s/%%''', pg_temp.x(40))), '2', 'a reader opens them');
select is(pg_temp.take_back(9, 42)
  || pg_temp.val(8, format('select string_agg(split_part(name, ''/'', 3), '','') from storage.objects where name like ''thread/%s/%%''', pg_temp.x(40))), '1' || pg_temp.x(52), 'its message removed: nobody else opens it, but for the one another message carries');
select is(pg_temp.val(8, format('select count(*)::text from public.attachments where record_id = %L', pg_temp.x(40))), '1', 'nor reads its name');

-- ======== reactions ========
create function pg_temp.react(who int, n int, e text) returns text language sql as $$
  select pg_temp.act(who, format('insert into public.message_reactions (message_id, person_id, emoji) values (%L, %L, %L)', pg_temp.x(n), pg_temp.p(who), e)) $$;
create temp table before_reaction as select count(*) as n from public.notifications;
select is(pg_temp.react(8, 43, 'eyes'), '1', 'a reader reacts');
select is((select count(*) from public.notifications), (select n from before_reaction), 'which tells nobody');
select is((select thread_id from public.message_reactions where message_id = pg_temp.x(43)), pg_temp.x(40), 'it carries its remark, for the open chats');
select is(left(pg_temp.react(8, 43, 'ack'), 5), '23505', 'one for each person');
select is(array[pg_temp.act(8, format('update public.message_reactions set emoji = ''ack'' where message_id = %L', pg_temp.x(43))),
                pg_temp.act(8, format('update public.message_reactions set emoji = ''none'' where message_id = %L', pg_temp.x(43))),
                pg_temp.act(9, format('update public.message_reactions set emoji = ''ack'' where message_id = %L', pg_temp.x(43))),
                left(pg_temp.act(8, format('update public.message_reactions set emoji = ''fire'' where message_id = %L', pg_temp.x(43))), 5),
                left(pg_temp.react(11, 43, 'ack'), 5), left(pg_temp.react(8, 42, 'ack'), 5)],
  array['1', '1', '0', '42501', '42501', '42501'], 'changed and taken back by oneself only; no other sign, not by who cannot read it, not on a removed message');

-- ======== closing by itself ========
update public.threads set status = 'done_check' where id = pg_temp.x(30);
update public.thread_messages set created_at = now() - interval '61 days' where id = pg_temp.x(31);
update public.thread_messages set created_at = now() - interval '60 days' where thread_id = pg_temp.x(30) and system_event = 'done_check';
select is(pg_temp.say(32, 30, 2, 'Not yet') || (threads.auto_resolve() * 0)::text || pg_temp.status(30) || pg_temp.take_back(2, 32) || (threads.auto_resolve() * 0)::text || pg_temp.status(30),
  '10done_check10resolved', 'a message of who raised it stops the closing, one that was taken back does not');

-- ======== fix round: who lost the record since (F-1) ========
-- The Account Manager is told of a note on the task (told by set), and of a question on their KPI (asked one by one).
insert into public.tasks (id, key, title, brand_id, department_id, unit_id, assigned_by, assignee_id, status, due_at)
select pg_temp.x(2), 'MC-2', 'MC task 2', 'b0000000-0000-4000-8000-000000000001', d.id, d.unit_id, pg_temp.p(9), pg_temp.p(10), 'assigned', now() + interval '9 days'
from public.departments d where d.code = 'social_media';
select is(pg_temp.act(9, format('insert into public.threads (id, record_type, record_id, page_key, type) values (%L, ''task'', %L, ''tasks'', ''note'')', pg_temp.x(60), pg_temp.x(2)))
  || pg_temp.say(61, 60, 9, 'Old words', array[pg_temp.p(8), pg_temp.p(2)]) || pg_temp.say(62, 60, 9, 'Other old words', array[pg_temp.p(8)]), '111', 'the Account Manager and the Business Head are told');
select is(pg_temp.told(8, 61) || ' | ' || pg_temp.told(2, 61), 'remark_mention Old words | remark_mention Old words', 'with the words of then');
update public.tasks set brand_id = null where id = pg_temp.x(2);
select is(pg_temp.val(8, format('select count(*)::text from public.thread_messages where thread_id = %L', pg_temp.x(60))), '0', 'the task is no longer about their client: the Account Manager loses it, and the chat with it');
select is(pg_temp.edit(9, 61, 'New secret', array[pg_temp.p(8), pg_temp.p(2)]) || pg_temp.told(8, 61) || ' | ' || pg_temp.told(2, 61),
  '1remark_mention Old words | remark_mention New secret', 'a correction does not follow them; who still reads it gets it');
select is(pg_temp.take_back(9, 62) || pg_temp.told(8, 62), '1remark_mention - over', 'what is taken back is gone for them too');
select is(pg_temp.take_back(9, 61) || pg_temp.told(8, 61), '1remark_mention - over', 'also when it was corrected in between');

-- ======== the same where each person is asked about: a remark on a KPI ========
select is(pg_temp.act(2, format('insert into public.threads (id, record_type, record_id, page_key, anchor, type, assignee_id) values (%L, ''kpi'', %L, ''performance'', ''kpi:EMP-01'', ''question'', %L)', pg_temp.x(63), pg_temp.p(10), pg_temp.p(10)))
  || pg_temp.say(64, 63, 2, 'Why the dip', array[pg_temp.p(9)]), '11', 'the Business Head asks on a KPI of the Employee and names their Team Lead');
select is(pg_temp.told(9, 64) || ' | ' || pg_temp.told(10, 64), 'remark_mention Why the dip | remark_assigned Why the dip', 'both are told');
update public.people set manager_id = pg_temp.p(2), department_id = (select id from public.departments where code = 'seo') where id = pg_temp.p(10);
select is(pg_temp.val(9, format('select count(*)::text from public.thread_messages where thread_id = %L', pg_temp.x(63))), '0', 'the Employee changes team: the Team Lead reads it no more');
-- What becomes of the email: the first answer that is not "wait", quiet hours and all.
create function pg_temp.fate(who int, n int) returns text language sql as $$
  select a.what from generate_series(0, 48) h, public.notifications n
  cross join lateral (select p.o_action || coalesce(' ' || p.o_detail, '') as what from delivery.plan(n, 'email', now() + h * interval '30 minutes') p) a
  where n.recipient_id = pg_temp.p(who) and n.link_query like '%msg=' || pg_temp.x($2) and a.what not like 'hold%' order by h limit 1 $$;
select is(pg_temp.fate(9, 64), 'skip no_access', 'an email that waited until then is not sent');
select is(pg_temp.fate(10, 64), 'send', 'the one to the owner is');

-- ======== a reaction is for the wording it was given to (F-3) ========
select is(pg_temp.react(10, 64, 'ack'), '1', 'the owner acknowledges the question');
select is(pg_temp.edit(2, 64, 'Why the rise') || pg_temp.told(9, 64) || ' | ' || pg_temp.told(10, 64), '1remark_mention Why the dip | remark_assigned Why the rise', 'which is then another question: only the owner gets the new words');
select is((select emoji from public.message_reactions where message_id = pg_temp.x(64)), 'none', 'the acknowledgement does not stand under it');
select is(pg_temp.act(10, format('update public.message_reactions set emoji = ''eyes'' where message_id = %L', pg_temp.x(64))), '1', 'they may react again');

-- ======== an answer saved while the question is corrected (F-2) ========
-- The guard has looked before the answer came: here it is switched off, so the second look alone decides.
select is(pg_temp.say(65, 63, 10, 'It was a holiday'), '1', 'an answer');
alter table public.thread_messages disable trigger thread_messages_22_edit;
select is(pg_temp.edit(2, 64, 'Why the fall'), '42501: Somebody has already answered this, so its wording stays. Write a new message instead (docs/03 §1)', 'refused by the second look, with the remark locked');
insert into public.thread_messages (thread_id, author_id, body, kind, system_event, attachments)
values (pg_temp.x(63), pg_temp.p(2), 'made a task', 'system', 'promoted_task', jsonb_build_array(jsonb_build_object('message_id', pg_temp.x(65))));
select is(pg_temp.edit(10, 65, 'It was no holiday'), '42501: A task or decision was made from this message, so its wording stays. Write a new message instead (docs/03 §1)', 'nor when a task was made of it meanwhile');
alter table public.thread_messages enable trigger thread_messages_22_edit;

select * from finish();
rollback;

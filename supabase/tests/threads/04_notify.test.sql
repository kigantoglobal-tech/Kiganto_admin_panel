-- P1-T09: notifications from remarks (docs/03 §1 Participants, §4 Grouping, §6 Fan-out; N4, N5, N13).
-- T1: instruction on task KG-1001 raised by the TL; the owner is the Employee (the task's assignee).
-- The AM, the DMH and the TL read task 1; HR and Talent do not (02_visibility).
begin;
select plan(32);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users values
  (1, 'founder', 'a0000000-0000-4000-8000-000000000001'), (2, 'bh', 'a0000000-0000-4000-8000-000000000002'),
  (3, 'dmh', 'a0000000-0000-4000-8000-000000000003'), (4, 'oh', 'a0000000-0000-4000-8000-000000000004'),
  (5, 'hos', 'a0000000-0000-4000-8000-000000000005'), (6, 'exec', 'a0000000-0000-4000-8000-000000000006'),
  (7, 'ops', 'a0000000-0000-4000-8000-000000000007'), (8, 'am', 'a0000000-0000-4000-8000-000000000008'),
  (9, 'tl', 'a0000000-0000-4000-8000-000000000009'), (10, 'emp', 'a0000000-0000-4000-8000-000000000010'),
  (11, 'hr', 'a0000000-0000-4000-8000-000000000011'), (12, 'talent', 'a0000000-0000-4000-8000-000000000012'),
  (13, 'fin', 'a0000000-0000-4000-8000-000000000013'), (14, 'admin', 'a0000000-0000-4000-8000-000000000014');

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
-- As run_as, but 'ok' or the SQLSTATE and message (always undone).
create function pg_temp.err_as(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    raise exception using errcode = 'XT003', message = 'ok';
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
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
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(u.id, q), ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;
-- A reply on T1 by that person.
create function pg_temp.reply(p uuid, body text, mentions uuid[] default null) returns text language sql as $$
  select pg_temp.act(p, format($q$ insert into public.thread_messages (thread_id, author_id, body, mentions)
    values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), %L, %L) $q$, body, mentions));
$$;
-- Notifications of one person about T1: "kind/reason", sorted (one transaction: created_at ties).
create function pg_temp.got(p uuid, t uuid default '09000000-0000-4000-8000-000000000001') returns text language sql as $$
  select coalesce(string_agg(n.kind || '/' || n.reason, ' ' order by n.kind, n.reason), '-')
  from public.notifications n where n.recipient_id = p and n.thread_id = t;
$$;

-- ---- N4: a new remark tells its owner once, and never the one who wrote it -------------------------
select is(array[
  pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.threads (id, record_type, record_id, page_key, type)
    values ('09000000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (id, thread_id, author_id, body)
    values ('09100000-0000-4000-8000-000000000001', '09000000-0000-4000-8000-000000000001', public.current_person_id(), 'Please add captions to all three posts') $q$)],
  array['ok', 'ok'], 'the TL raises an instruction on KG-1001 with its first message');
select results_eq(
  $$ select n.recipient_id::text, n.kind, n.reason, n.priority::text, n.actor_id::text, n.link_path, n.link_query,
            n.record_type, n.record_id::text, n.title
     from public.notifications n where n.thread_id = '09000000-0000-4000-8000-000000000001' $$,
  $$ values ('a0000000-0000-4000-8000-000000000010', 'remark_assigned', 'assigned', 'high', 'a0000000-0000-4000-8000-000000000009',
             '/tasks/KG-1001', 'thread=09000000-0000-4000-8000-000000000001&msg=09100000-0000-4000-8000-000000000001',
             'task', 'd0000000-0000-4000-8000-000000000001',
             'Isha T. assigned you an instruction on KG-1001 · Draft the January content calendar for Demo Foods') $$,
  'N4: exactly one notification, for the owner (remark_assigned, high), and none for the TL who wrote it');
select is(pg_temp.matrix('select 1 from public.notifications'),
  pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), 'notifications: only the recipient reads them');

-- ---- N5: replies within 10 minutes share one group --------------------------------------------------
select is(array[pg_temp.reply('a0000000-0000-4000-8000-000000000010', 'Working on it'),
                pg_temp.reply('a0000000-0000-4000-8000-000000000010', 'First caption done'),
                pg_temp.reply('a0000000-0000-4000-8000-000000000010', 'Second caption done'),
                pg_temp.reply('a0000000-0000-4000-8000-000000000010', 'Third caption done'),
                pg_temp.reply('a0000000-0000-4000-8000-000000000010', 'All three are in the drive')],
  array['ok', 'ok', 'ok', 'ok', 'ok'], 'the Employee replies five times');
select results_eq(
  $$ select count(*)::int, count(distinct n.group_key)::int, min(n.group_key) like 'thread:09000000-0000-4000-8000-000000000001:reply:%'
     from public.notifications n
     where n.recipient_id = 'a0000000-0000-4000-8000-000000000009' and n.kind = 'remark_reply' and n.reason = 'reply' $$,
  $$ values (5, 1, true) $$, 'N5: the TL gets five replies, all with one group_key');
select is((select status::text from public.threads where id = '09000000-0000-4000-8000-000000000001'), 'answered',
  'the owner''s reply moved the remark to answered');
update public.notifications set created_at = created_at - interval '11 minutes'
where recipient_id = 'a0000000-0000-4000-8000-000000000009';
select is(pg_temp.reply('a0000000-0000-4000-8000-000000000010', 'One more thing'), 'ok', 'a sixth reply, 11 minutes later');
select results_eq(
  $$ select count(*)::int, count(distinct n.group_key)::int from public.notifications n
     where n.recipient_id = 'a0000000-0000-4000-8000-000000000009' and n.kind = 'remark_reply' $$,
  $$ values (6, 2) $$, 'N5: after 10 minutes a reply starts a new group');

-- ---- N13: a mention of someone who cannot see the record is refused --------------------------------
select is(pg_temp.err_as('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (thread_id, author_id, body, mentions)
    values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), 'Kavya, see this', '{a0000000-0000-4000-8000-000000000011}') $q$),
  '42501: Kavya T. can''t see this record (docs/03 §1)', 'N13: mentioning HR on a task HR cannot read is refused, with the reason');
select is(pg_temp.err_as('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (thread_id, author_id, body, mentions)
    values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), 'Both of you',
            '{a0000000-0000-4000-8000-000000000008,a0000000-0000-4000-8000-000000000011}') $q$),
  '42501: Kavya T. can''t see this record (docs/03 §1)', 'N13: one of two mentions cannot see: refused, naming only that person');
select is(pg_temp.err_as('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (thread_id, author_id, body, mentions)
    values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), 'Who?', '{0a000000-0000-4000-8000-000000000099}') $q$),
  '42501: Someone can''t see this record (docs/03 §1)', 'N13: an unknown person is refused too (fail closed)');
select is(pg_temp.val('a0000000-0000-4000-8000-000000000009', $q$ select string_agg(coalesce(c.display_name, '?') || '=' || c.can_see, ',' order by c.display_name nulls first)
    from public.thread_mention_check('task', 'd0000000-0000-4000-8000-000000000001', 'tasks',
      '{a0000000-0000-4000-8000-000000000008,a0000000-0000-4000-8000-000000000011,0a000000-0000-4000-8000-000000000099}') c $q$),
  '?=false,Harish T.=true,Kavya T.=false', 'the composer''s check: the AM can see the task, HR and an unknown id cannot');
select is(pg_temp.val('a0000000-0000-4000-8000-000000000011', $q$ select count(*) from public.thread_mention_check('task',
    'd0000000-0000-4000-8000-000000000001', 'tasks', '{a0000000-0000-4000-8000-000000000008}') $q$),
  '0', 'the composer''s check answers nothing about a record the asker cannot read');

-- ---- mentions, watchers and mute (docs/03 §1 Participants) ------------------------------------------
select is(pg_temp.reply('a0000000-0000-4000-8000-000000000009', 'Harish, please confirm with the client',
                        '{a0000000-0000-4000-8000-000000000008}'), 'ok', 'the TL mentions the AM');
select is(array[pg_temp.got('a0000000-0000-4000-8000-000000000008'),
                (select role::text from public.thread_participants where thread_id = '09000000-0000-4000-8000-000000000001'
                   and person_id = 'a0000000-0000-4000-8000-000000000008')],
  array['remark_mention/mentioned', 'mentioned'], 'the AM is told once (remark_mention) and is in the remark as mentioned');
select is(pg_temp.reply('a0000000-0000-4000-8000-000000000010', 'Waiting for the client'), 'ok', 'the Employee replies');
select is(pg_temp.got('a0000000-0000-4000-8000-000000000008'), 'remark_mention/mentioned',
  'a mentioned person does not get later replies until they reply');
select is(array[pg_temp.reply('a0000000-0000-4000-8000-000000000008', 'Client confirmed'),
                pg_temp.reply('a0000000-0000-4000-8000-000000000010', 'Thanks, publishing')],
  array['ok', 'ok'], 'the AM replies, then the Employee');
select is(pg_temp.got('a0000000-0000-4000-8000-000000000008'), 'remark_mention/mentioned remark_reply/watching',
  'after replying once, the AM is a watcher and gets replies');
select is(array[
  pg_temp.act('a0000000-0000-4000-8000-000000000008', $q$ update public.thread_participants set muted = true
    where thread_id = '09000000-0000-4000-8000-000000000001' and person_id = public.current_person_id() $q$),
  pg_temp.reply('a0000000-0000-4000-8000-000000000010', 'Published'),
  pg_temp.reply('a0000000-0000-4000-8000-000000000009', 'Harish, FYI', '{a0000000-0000-4000-8000-000000000008}')],
  array['ok', 'ok', 'ok'], 'the AM mutes the remark; the Employee replies; the TL mentions the AM again');
select is(pg_temp.got('a0000000-0000-4000-8000-000000000008'),
  'remark_mention/mentioned remark_mention/mentioned remark_reply/watching', 'mute stops replies, not mentions');

-- ---- notify never tells someone who may not read the record ----------------------------------------
insert into public.thread_participants (thread_id, person_id, role) values
  ('09000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000012', 'watcher');
select is(array[pg_temp.act('a0000000-0000-4000-8000-000000000003', $q$ insert into public.thread_participants (thread_id, person_id, role)
                  values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), 'watcher') $q$),
                pg_temp.reply('a0000000-0000-4000-8000-000000000010', 'Live now')],
  array['ok', 'ok'], 'Talent is made a watcher by hand; the DMH watches; the Employee replies');
select is(array[pg_temp.got('a0000000-0000-4000-8000-000000000012'), pg_temp.got('a0000000-0000-4000-8000-000000000003')],
  array['-', 'remark_reply/watching'], 'a watcher who cannot read the task (Talent) is not told; the DMH is');
update public.people set auth_user_id = null where id = 'a0000000-0000-4000-8000-000000000003';
select is(pg_temp.reply('a0000000-0000-4000-8000-000000000010', 'Stats tomorrow'), 'ok', 'the DMH is unlinked; the Employee replies');
select is(pg_temp.got('a0000000-0000-4000-8000-000000000003'), 'remark_reply/watching',
  'a person who cannot be evaluated (never signed in) is not told (fail closed)');
update public.people set auth_user_id = id where id = 'a0000000-0000-4000-8000-000000000003';

-- ---- escalation: urgent at once, the owner and their manager are told (critical) --------------------
select is(array[
  pg_temp.act('a0000000-0000-4000-8000-000000000008', $q$ insert into public.threads (id, record_type, record_id, page_key, type)
    values ('09000000-0000-4000-8000-000000000002', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'escalation') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000008', $q$ insert into public.thread_messages (thread_id, author_id, body)
    values ('09000000-0000-4000-8000-000000000002', public.current_person_id(), 'Client is unhappy with the delay') $q$)],
  array['ok', 'ok'], 'the AM escalates on KG-1001');
select results_eq(
  $$ select t.priority::text, t.escalated_at is not null, t.assignee_id::text,
            t.due_at = work.add_working_hours(now(), 4, 'a0000000-0000-4000-8000-000000000010'),
            (select string_agg(p.person_id::text || ' ' || p.role, ', ' order by p.person_id)
             from public.thread_participants p where p.thread_id = t.id)
     from public.threads t where t.id = '09000000-0000-4000-8000-000000000002' $$,
  $$ values ('urgent', true, 'a0000000-0000-4000-8000-000000000010', true,
             'a0000000-0000-4000-8000-000000000008 raiser, a0000000-0000-4000-8000-000000000009 watcher, a0000000-0000-4000-8000-000000000010 assignee') $$,
  'escalation: urgent, escalated now, reply-by 4 working hours of the owner, the owner''s manager (the TL) pulled in');
select results_eq(
  $$ select n.recipient_id::text, n.kind, n.reason, n.priority::text from public.notifications n
     where n.thread_id = '09000000-0000-4000-8000-000000000002' order by 1 $$,
  $$ values ('a0000000-0000-4000-8000-000000000009', 'remark_escalation', 'escalated', 'critical'),
            ('a0000000-0000-4000-8000-000000000010', 'remark_escalation', 'escalated', 'critical') $$,
  'escalation: the owner and their manager are told (critical); the AM is not');

-- ---- notes tell nobody except on @mention -----------------------------------------------------------
select is(array[
  pg_temp.act('a0000000-0000-4000-8000-000000000010', $q$ insert into public.threads (id, record_type, record_id, page_key)
    values ('09000000-0000-4000-8000-000000000003', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000010', $q$ insert into public.thread_messages (thread_id, author_id, body)
    values ('09000000-0000-4000-8000-000000000003', public.current_person_id(), 'Caption drafts v2 attached') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (thread_id, author_id, body)
    values ('09000000-0000-4000-8000-000000000003', public.current_person_id(), 'Looks good') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (thread_id, author_id, body, mentions)
    values ('09000000-0000-4000-8000-000000000003', public.current_person_id(), 'Harish, for the client', '{a0000000-0000-4000-8000-000000000008}') $q$)],
  array['ok', 'ok', 'ok', 'ok'], 'a note by the Employee, a reply by the TL, then a mention of the AM');
select is((select string_agg(n.recipient_id::text || ' ' || n.kind, ', ') from public.notifications n
           where n.thread_id = '09000000-0000-4000-8000-000000000003'),
  'a0000000-0000-4000-8000-000000000008 remark_mention', 'a note tells nobody but the person mentioned');

-- ---- threads.notify() itself ------------------------------------------------------------------------
select is(threads.notify('remark_mention', 'mentioned',
    '{a0000000-0000-4000-8000-000000000009,a0000000-0000-4000-8000-000000000009,a0000000-0000-4000-8000-000000000010,null,a0000000-0000-4000-8000-000000000011}',
    'a0000000-0000-4000-8000-000000000009', 'Test', null, '/tasks/KG-1001', null, 'task', 'd0000000-0000-4000-8000-000000000001'),
  1, 'notify(): drops the actor, repeats, nulls and anyone who may not read the record (HR): 1 of 5');
select is(array[pg_temp.run_as('a0000000-0000-4000-8000-000000000010', $q$ select threads.notify('digest', 'digest',
    '{a0000000-0000-4000-8000-000000000010}', null, 'x', null, '/', null, 'task', 'd0000000-0000-4000-8000-000000000001') $q$),
  pg_temp.run_as('a0000000-0000-4000-8000-000000000010', 'select threads.auto_resolve()')],
  array['42501', '42501'], 'notify() and auto_resolve() run only inside the database (owner), never from the API');

select * from finish();
rollback;

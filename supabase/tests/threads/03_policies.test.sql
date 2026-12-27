-- P1-T09: RLS of threads, thread_messages, thread_participants and message_reactions, for the 14 users.
-- The remarks are written through the API as each person (RLS, guards and triggers all apply).
--
-- Fixtures (fictional):
--   T1 instruction on task KG-1001 (b1, social media), raised by the TL; owner the Employee (the task's
--      assignee, by default). M1 by the TL, M2 the Employee's reply (T1 becomes answered).
--   T2 note on brand b2 (test-threads), by the Employee. M3.
--   T3 instruction on the page people, by the BH; owner HR (settings.page_owners: people = hr). M4.
--   T4 feedback on the Employee (person), by HR; owner HR (no default owner on a person, and only HR reads
--      a person record's content, P1-T04 H-2: giving it to the TL is refused, asserted below). M5, HR's
--      opening message, is not a reply, so T4 stays open.
--   Reactions: the Employee acks M1, the TL eyes M3. As postgres, Talent is added as a watcher of T1 and T4
--   (participation never widens reading).
-- Readers of the records (02_visibility):
--   task 1   founder bh dmh am tl emp        brand b2  founder bh hos ops am tl emp fin
--   people   founder bh hr                   person 10 hr (P1-T04's content check for a person)
-- Expected per user (founder bh dmh oh hos exec ops am tl emp hr talent fin admin):
--   threads       T1+T2+T3 3 3; dmh T1; hos T2; ops T2; am T1 T2; tl T1 T2; emp T1 T2; hr T3 T4; fin T2
--   messages      T1 2, T2 1, T3 1, T4 1
--   participants  T1 3 (tl raiser, emp assignee, talent watcher), T2 1 (emp), T3 2 (bh, hr), T4 2 (hr, talent)
--   reactions     M1 (T1) 1, M3 (T2) 1
begin;
select plan(33);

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
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(u.id, q), ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.everyone(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || v, ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;

-- ---- fixtures ---------------------------------------------------------------------------------------
select is(array[
  pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.threads (id, record_type, record_id, page_key, type)
    values ('09000000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (id, thread_id, author_id, body)
    values ('09100000-0000-4000-8000-000000000001', '09000000-0000-4000-8000-000000000001', public.current_person_id(), 'Please add captions to all three posts') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000010', $q$ insert into public.thread_messages (id, thread_id, author_id, body)
    values ('09100000-0000-4000-8000-000000000002', '09000000-0000-4000-8000-000000000001', public.current_person_id(), 'On it, by noon') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000010', $q$ insert into public.threads (id, record_type, record_id, page_key, type)
    values ('09000000-0000-4000-8000-000000000002', 'brand', 'b0000000-0000-4000-8000-000000000002', 'brand:test-threads', 'note') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000010', $q$ insert into public.thread_messages (id, thread_id, author_id, body)
    values ('09100000-0000-4000-8000-000000000003', '09000000-0000-4000-8000-000000000002', public.current_person_id(), 'Logo files are in the shared drive') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000002', $q$ insert into public.threads (id, record_type, record_id, page_key, type)
    values ('09000000-0000-4000-8000-000000000003', 'page', null, 'people', 'instruction') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000002', $q$ insert into public.thread_messages (id, thread_id, author_id, body)
    values ('09100000-0000-4000-8000-000000000004', '09000000-0000-4000-8000-000000000003', public.current_person_id(), 'Please refresh the org chart') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000011', $q$ insert into public.threads (id, record_type, record_id, page_key, type, assignee_id)
    values ('09000000-0000-4000-8000-000000000004', 'person', 'a0000000-0000-4000-8000-000000000010', 'people', 'feedback',
            'a0000000-0000-4000-8000-000000000011') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000011', $q$ insert into public.thread_messages (id, thread_id, author_id, body)
    values ('09100000-0000-4000-8000-000000000005', '09000000-0000-4000-8000-000000000004', public.current_person_id(), 'Probation review notes, please add yours') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000010', $q$ insert into public.message_reactions (message_id, person_id, emoji)
    values ('09100000-0000-4000-8000-000000000001', public.current_person_id(), 'ack') $q$),
  pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.message_reactions (message_id, person_id, emoji)
    values ('09100000-0000-4000-8000-000000000003', public.current_person_id(), 'eyes') $q$)],
  array['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok'],
  'fixtures: 4 remarks, 5 messages and 2 reactions written through the API by the TL, the Employee, the BH and HR');
insert into public.thread_participants (thread_id, person_id, role) values
  ('09000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000012', 'watcher'),
  ('09000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000012', 'watcher');
select results_eq(
  $$ select t.id::text, t.status::text, t.assignee_id::text, t.record_label, t.message_count from public.threads t order by t.id $$,
  $$ values ('09000000-0000-4000-8000-000000000001', 'answered', 'a0000000-0000-4000-8000-000000000010',
             'KG-1001 · Draft the January content calendar for Demo Foods', 2),
            ('09000000-0000-4000-8000-000000000002', 'open', null, 'Test Threads', 1),
            ('09000000-0000-4000-8000-000000000003', 'open', 'a0000000-0000-4000-8000-000000000011', 'People', 1),
            ('09000000-0000-4000-8000-000000000004', 'open', 'a0000000-0000-4000-8000-000000000011', 'Jai T.', 1) $$,
  'fixtures: owners by default (task assignee, page owner) or as picked; labels filled; the owner''s reply answered T1');
select is(pg_temp.act('a0000000-0000-4000-8000-000000000011', $q$ insert into public.threads (record_type, record_id, page_key, type, assignee_id)
    values ('person', 'a0000000-0000-4000-8000-000000000010', 'people', 'feedback', 'a0000000-0000-4000-8000-000000000009') $q$),
  '42501: Isha T. can''t see this record (docs/03 §1)',
  'a person remark cannot be given to the TL: only HR reads a person record''s content (P1-T04 H-2), so the owner check refuses');

-- ---- select -----------------------------------------------------------------------------------------
select is(pg_temp.matrix('select 1 from public.threads'),
  pg_temp.want('3 3 1 1 1 0 1 2 2 2 2 0 1 0'), 'threads: as the record''s content (T4 on a person: HR only; Talent, a participant only, reads none) (Q-35: the Operations Head too)');
select is(pg_temp.matrix('select 1 from public.thread_messages'),
  pg_temp.want('4 4 2 2 1 0 1 3 3 3 2 0 1 0'), 'thread_messages: as the remark (Q-35: the Operations Head too)');
select is(pg_temp.matrix('select 1 from public.thread_participants'),
  pg_temp.want('6 6 3 3 1 0 1 4 4 4 4 0 1 0'), 'thread_participants: as the remark (Q-35: the Operations Head too)');
select is(pg_temp.matrix('select 1 from public.message_reactions'),
  pg_temp.want('2 2 1 1 1 0 1 2 2 2 0 0 1 0'), 'message_reactions: as the message (Q-35: the Operations Head too)');

-- ---- threads insert ---------------------------------------------------------------------------------
select is(pg_temp.matrix($q$ insert into public.threads (record_type, record_id, page_key)
    values ('task', 'd0000000-0000-4000-8000-000000000001', 'tasks') $q$),
  pg_temp.want('1 1 1 1 42501 42501 42501 1 1 1 42501 42501 42501 42501'),
  'threads insert (note): everyone who reads the task (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.threads (record_type, record_id, page_key, type)
    values ('task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction') $q$),
  pg_temp.want('1 1 1 1 42501 42501 42501 1 1 42501 42501 42501 42501 42501'),
  'threads insert (instruction, owner by default): readers in a raiser role; the Employee starts notes only (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.threads (record_type, record_id, page_key, type, assignee_id)
    values ('task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction', 'a0000000-0000-4000-8000-000000000011') $q$),
  pg_temp.everyone('42501'), 'threads insert: an owner who cannot read the task (HR) is refused for everyone');
select is(pg_temp.matrix($q$ insert into public.threads (record_type, page_key) values ('page', 'sales') $q$),
  pg_temp.want('1 1 42501 42501 1 1 1 1 42501 42501 42501 42501 1 42501'), 'threads insert (page note): who opens the page');
select is(pg_temp.matrix($q$ insert into public.threads (record_type, record_id, page_key)
    values ('thread', '09000000-0000-4000-8000-000000000001', 'tasks') $q$),
  pg_temp.everyone('22023'), 'threads insert: no remark on a remark');
select is(pg_temp.matrix($q$ insert into public.threads (record_type, record_id, page_key)
    values ('task', 'd0000000-0000-4000-8000-000000000099', 'tasks') $q$),
  pg_temp.everyone('42501'), 'threads insert: a record that does not exist (same refusal as one you cannot see)');

-- ---- thread_messages insert -------------------------------------------------------------------------
select is(pg_temp.matrix($q$ insert into public.thread_messages (thread_id, author_id, body)
    values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), 'Noted') $q$),
  pg_temp.want('1 1 1 1 42501 42501 42501 1 1 1 42501 42501 42501 42501'),
  'thread_messages insert: everyone who reads the remark replies (N22); Talent, a participant only, does not (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.thread_messages (thread_id, author_id, body)
    values ('09000000-0000-4000-8000-000000000004', public.current_person_id(), 'Noted') $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501'),
  'thread_messages insert on a person remark: HR only (the content readers of a person, P1-T04 H-2)');
select is(pg_temp.matrix($q$ insert into public.thread_messages (thread_id, author_id, body, kind, system_event)
    values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), 'Resolved', 'system', 'resolved') $q$),
  pg_temp.everyone('42501'), 'thread_messages insert: nobody writes a system line');
select is(pg_temp.matrix($q$ insert into public.thread_messages (thread_id, author_id, body)
    values ('09000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'In the TL''s name') $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'),
  'thread_messages insert: only in one''s own name');

-- ---- thread_participants insert ---------------------------------------------------------------------
select is(pg_temp.matrix($q$ insert into public.thread_participants (thread_id, person_id, role)
    values ('09000000-0000-4000-8000-000000000001', public.current_person_id(), 'watcher') $q$),
  pg_temp.want('1 1 1 1 42501 42501 42501 1 23505 23505 42501 42501 42501 42501'),
  'thread_participants insert: readers watch (the TL and the Employee are in already) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.thread_participants (thread_id, person_id, role)
    values ('09000000-0000-4000-8000-000000000002', public.current_person_id(), 'assignee') $q$),
  pg_temp.everyone('42501'), 'thread_participants insert: only as a watcher');
select is(pg_temp.matrix($q$ insert into public.thread_participants (thread_id, person_id, role)
    values ('09000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000008', 'watcher') $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501 42501'),
  'thread_participants insert: only oneself (the AM adding the AM)');

-- ---- message_reactions insert -----------------------------------------------------------------------
select is(pg_temp.matrix($q$ insert into public.message_reactions (message_id, person_id, emoji)
    values ('09100000-0000-4000-8000-000000000001', public.current_person_id(), 'thumbs_up') $q$),
  pg_temp.want('1 1 1 1 42501 42501 42501 1 1 23505 42501 42501 42501 42501'), 'message_reactions insert: readers of the message; the Employee has one there already (one for each person, P5) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ insert into public.message_reactions (message_id, person_id, emoji)
    values ('09100000-0000-4000-8000-000000000001', public.current_person_id(), 'ok') $q$),
  pg_temp.everyone('42501'), 'message_reactions insert: only ack, thumbs_up and eyes (spec)');
select is(pg_temp.matrix($q$ insert into public.message_reactions (message_id, person_id, emoji)
    values ('09100000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009', 'thumbs_up') $q$),
  pg_temp.want('42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'),
  'message_reactions insert: only in one''s own name');

-- ---- updates ----------------------------------------------------------------------------------------
select is(pg_temp.matrix($q$ update public.threads set priority = 'high' where id = '09000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 1 42501 0 0 0 42501 1 42501 0 0 0 0'),
  'threads update (priority): top, the raiser (TL) and the owner''s line (DMH); not the AM or the owner (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.threads set anchor = 'row:x' where id = '09000000-0000-4000-8000-000000000001' $q$),
  pg_temp.everyone('42501'), 'threads update: record, page and anchor are not granted');
select is(pg_temp.matrix($q$ update public.threads set status = 'cancelled' where id = '09000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 42501 42501 0 0 0 42501 42501 42501 0 0 0 0'),
  'threads update: an answered remark cannot be cancelled (only open, by the raiser; 05_status) (Q-35: the Operations Head too)');
select is(pg_temp.matrix($q$ update public.thread_messages set body = 'Please add captions to the three posts'
    where id = '09100000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 42501 0 0 0 0 0'), 'thread_messages update: nobody else''s; an instruction that was answered keeps its wording (P5)');
select is(pg_temp.matrix($q$ update public.thread_messages set body = 'On it, by one' where id = '09100000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), 'thread_messages update: the author edits their own message');
select is(pg_temp.matrix($q$ update public.thread_messages set kind = 'system' where id = '09100000-0000-4000-8000-000000000001' $q$),
  pg_temp.everyone('42501'), 'thread_messages update: only body, mentions and removed_at are granted');
select is(pg_temp.matrix($q$ update public.thread_participants set muted = true where thread_id = '09000000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 1 1 0 0 0 0'), 'thread_participants update: one''s own row on a readable remark (not Talent''s)');
select is(pg_temp.matrix($q$ update public.thread_participants set role = 'raiser' where thread_id = '09000000-0000-4000-8000-000000000001' $q$),
  pg_temp.everyone('42501'), 'thread_participants update: only last_read_at and muted are granted');
select is(pg_temp.matrix($q$ update public.message_reactions set emoji = 'eyes' where message_id = '09100000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 1 0 0 0 0'), 'message_reactions update: one''s own reaction');

-- ---- deletes ----------------------------------------------------------------------------------------
select is(array[pg_temp.matrix('delete from public.threads'), pg_temp.matrix('delete from public.thread_messages'),
                pg_temp.matrix('delete from public.thread_participants'), pg_temp.matrix('delete from public.message_reactions')],
  array[pg_temp.everyone('42501'), pg_temp.everyone('42501'), pg_temp.everyone('42501'), pg_temp.everyone('42501')],
  'nobody deletes from the thread tables (G-02)');

select * from finish();
rollback;

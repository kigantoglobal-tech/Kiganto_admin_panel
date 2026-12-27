-- P1-T09 round 2: the fixes for the round 1 security review (orchestration/reports/P1-T09-security.md).
--   H-1  audit_log rows of the remark tables are read only by a reader of the remark (on top of P1-T04's
--        can_see_audit_row): HR's remark on a person record no longer reaches the Founder through the log.
--   L-1  the opening message is the raiser's first message: a reader who writes first on a remark
--        inserted without a message sends no "assigned you" notice, and the owner's first message is a
--        reply (answered, the raiser is told).
--   L-2  a reopened remark can be resolved again by those who may resolve it (docs/03 §1 keeps "anyone in
--        the thread reopens").
--   I-3  a recipient changes only read_at, seen_at, done_at and snoozed_until of their notifications.
--   I-5  messages of a resolved or cancelled remark can no longer be edited.
-- Every block has a control that fails on 734940a (round 1) and controls that pass on both.
begin;
select plan(31);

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

-- Fixture ids (fictional). r = remark, m = message.
create temp table ids (k text primary key, v uuid) on commit drop;
grant select on ids to authenticated;

-- run_as: the statement's row count (or SQLSTATE), always rolled back. act: run and keep, 'ok' or the
-- error. val: one value, kept.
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
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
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
-- A query run with a fresh snapshot (a subquery in the same statement as an act() does not see its writes).
create function pg_temp.got(q text) returns text language plpgsql as $$
declare
  res text;
begin
  execute q into res;
  return res;
end $$;
create function pg_temp.id(k text) returns uuid language sql as $$ select v from pg_temp.ids where ids.k = $1 $$;
-- The audit rows of one remark, in all five remark tables (as the audit check maps them). Built as the
-- owner, so the entries are literals: the query reads no remark table under the reader's RLS, and not what the
-- entries held (audit_images is for that, P5-T01 L-1).
create function pg_temp.audit_of(k text) returns text language sql as $$
  select 'select 1 from public.audit_log a where a.id in (' || coalesce(string_agg(a.id::text, ','), 'null') || ')'
  from public.audit_log a
  where (a.table_name = 'threads' and a.record_id = pg_temp.id(k))
     or (a.table_name in ('thread_messages', 'thread_participants') and coalesce(a.after, a.before) ->> 'thread_id' = pg_temp.id(k)::text)
     or (a.table_name = 'message_reactions' and coalesce(a.after, a.before) ->> 'message_id' in
           (select m.id::text from public.thread_messages m where m.thread_id = pg_temp.id(k)))
     or (a.table_name = 'attachments' and coalesce(a.after, a.before) ->> 'record_id' = pg_temp.id(k)::text);
$$;

-- =====================================================================================================
-- H-1: the audit trail of a remark follows the remark
-- =====================================================================================================
-- HR's feedback on the Employee's person record (HR only reads it; HR owns it), with an edit, a reaction,
-- an attached file and a removal. The TL's instruction on task KG-1001 is the control the Founder reads.
insert into ids values ('person', pg_temp.val('a0000000-0000-4000-8000-000000000011', $q$
  select public.start_thread('person', 'a0000000-0000-4000-8000-000000000010', 'people', null, 'feedback',
                             'R2-PERSON-SECRET opening text', 'a0000000-0000-4000-8000-000000000011')::text $q$)::uuid);
insert into ids values ('task', pg_temp.val('a0000000-0000-4000-8000-000000000009', $q$
  select public.start_thread('task', 'd0000000-0000-4000-8000-000000000001', 'tasks', null, 'instruction',
                             'R2-TASK-TEXT opening text', 'a0000000-0000-4000-8000-000000000010')::text $q$)::uuid);
insert into ids select 'm_person', m.id from public.thread_messages m where m.thread_id = pg_temp.id('person') and m.kind = 'message';
insert into ids select 'm_task', m.id from public.thread_messages m where m.thread_id = pg_temp.id('task') and m.kind = 'message';
-- Files attached by hand (as the owner: the upload path is 06_attachments_realtime's); the audit trigger
-- records them as any attachments row.
insert into public.attachments (record_type, record_id, storage_path, name)
values ('thread', pg_temp.id('person'), 'thread/' || pg_temp.id('person') || '/0a100000-0000-4000-8000-000000000001/R2-SECRET-FILE.pdf', 'R2-SECRET-FILE.pdf'),
       ('thread', pg_temp.id('task'), 'thread/' || pg_temp.id('task') || '/0a100000-0000-4000-8000-000000000002/R2-TASK-FILE.pdf', 'R2-TASK-FILE.pdf');

select is(array[
    pg_temp.act('a0000000-0000-4000-8000-000000000011', format($q$ update public.thread_messages set body = 'R2-PERSON-SECRET edited' where id = %L $q$, pg_temp.id('m_person'))),
    pg_temp.act('a0000000-0000-4000-8000-000000000011', format($q$ insert into public.message_reactions (message_id, person_id, emoji) values (%L, public.current_person_id(), 'ack') $q$, pg_temp.id('m_person'))),
    pg_temp.act('a0000000-0000-4000-8000-000000000009', format($q$ update public.thread_messages set body = 'R2-TASK-TEXT edited' where id = %L $q$, pg_temp.id('m_task'))),
    pg_temp.act('a0000000-0000-4000-8000-000000000010', format($q$ insert into public.message_reactions (message_id, person_id, emoji) values (%L, public.current_person_id(), 'eyes') $q$, pg_temp.id('m_task')))],
  array['ok', 'ok', 'ok', 'ok'],
  'fixture: HR edits and reacts to the person remark''s message; the TL edits and the Employee reacts on the task remark');
-- Removed as the owner: HR removes what an open remark asks for only once it is closed (P5, 14_message_changes).
update public.thread_messages set removed_at = now(), body = '', original_body = null where id = pg_temp.id('m_person');
select is(array[
    pg_temp.got('select string_agg(distinct t, '','' order by t) from ('
                || replace(pg_temp.audit_of('person'), 'select 1 from', 'select a.table_name as t from') || ') x'),
    (pg_temp.got($q$ select count(*)::text from public.audit_log a
                     where a.before::text ~ 'R2-PERSON-SECRET' or a.after::text ~ 'R2-PERSON-SECRET' $q$)::int >= 3)::text],
  array['attachments,message_reactions,thread_messages,thread_participants,threads', 'true'],
  'fixture: the person remark left audit rows in all five remark tables, its text included (as the owner)');
select is(pg_temp.matrix(pg_temp.audit_of('person')), pg_temp.everyone('0'),
  'H-1: nobody reads the audit rows of HR''s person remark (the Founder read every one in round 1)');
select is(pg_temp.val('a0000000-0000-4000-8000-000000000001', $q$
    select count(*)::text from (select l.id, l.table_name, l.record_id, l.at, i.before, i.after from public.audit_log l cross join lateral public.audit_images(array[l.id]) i) a
    where a.before::text ~ '(R2-PERSON-SECRET|R2-SECRET-FILE)' or a.after::text ~ '(R2-PERSON-SECRET|R2-SECRET-FILE)'
       or (a.after ->> 'record_label' = 'Jai T.' and a.table_name = 'threads') $q$),
  '0', 'H-1: the Founder finds none of its text, file name or label (Jai T.) anywhere in audit_log');
select is(pg_temp.matrix($q$ select 1 from public.threads t join public.thread_messages m on m.thread_id = t.id
                             where t.id = (select v from ids where k = 'person') $q$),
  pg_temp.want('0 0 0 0 0 0 0 0 0 0 1 0 0 0'), 'control: HR still reads the person remark (HR only, as the content check says)');
select is(pg_temp.matrix(pg_temp.audit_of('task')),
  pg_temp.want(g || ' ' || g || ' 0 0 0 0 0 0 0 0 0 0 0 0'),
  'control: the Founder still reads every audit row of the task remark (the Founder reads the task), and the Business Head (P2-T11); nobody else does')
from pg_temp.got('select count(*)::text from (' || pg_temp.audit_of('task') || ') x') g;
select ok(pg_temp.got('select count(*)::text from (' || pg_temp.audit_of('task') || ') x')::int >= 8
          and pg_temp.val('a0000000-0000-4000-8000-000000000001', $q$
                select count(*)::text from (select l.id, l.table_name, l.record_id, l.at, i.before, i.after from public.audit_log l cross join lateral public.audit_images(array[l.id]) i) a where a.after::text ~ 'R2-TASK-(TEXT|FILE)' $q$)::int >= 3,
  'control: those rows include the task remark''s text, its edit and its file (all five tables)');
-- The check on its own, as the Founder: rows whose remark cannot be found fail closed; other tables
-- are not its business. Since P1-T04b (security R2-L1) signed-in users cannot call it (it takes
-- caller-chosen images); it runs inside public.can_read_audit_content(audit row id). So the mapping is
-- checked here as its owner would call it, with the Founder's claims set (pg_temp.val_owner).
create function pg_temp.val_owner(p uuid, q text) returns text language plpgsql as $f$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute q into res;
  perform set_config('request.jwt.claims', '', true);
  return res;
end $f$;
select is(pg_temp.val_owner('a0000000-0000-4000-8000-000000000001', format($q$ select array_to_string(array[
    public.can_see_thread_audit_row('threads', %1$L, null, null),
    public.can_see_thread_audit_row('threads', %2$L, null, null),
    public.can_see_thread_audit_row('threads', '0f000000-0000-4000-8000-0000000000ff', null, null),
    public.can_see_thread_audit_row('thread_messages', '0f000000-0000-4000-8000-0000000000ff', null, jsonb_build_object('thread_id', %1$L)),
    public.can_see_thread_audit_row('thread_messages', '0f000000-0000-4000-8000-0000000000ff', null, jsonb_build_object('thread_id', %2$L)),
    public.can_see_thread_audit_row('thread_messages', '0f000000-0000-4000-8000-0000000000ff', jsonb_build_object('thread_id', 'not a uuid'), null),
    public.can_see_thread_audit_row('thread_participants', null, jsonb_build_object('thread_id', %2$L), null),
    public.can_see_thread_audit_row('thread_participants', null, null, jsonb_build_object('person_id', %2$L)),
    public.can_see_thread_audit_row('message_reactions', null, null, jsonb_build_object('message_id', %4$L)),
    public.can_see_thread_audit_row('message_reactions', null, null, jsonb_build_object('message_id', %3$L)),
    public.can_see_thread_audit_row('message_reactions', null, null, jsonb_build_object('message_id', '0f000000-0000-4000-8000-0000000000ff')),
    public.can_see_thread_audit_row('attachments', '0f000000-0000-4000-8000-0000000000ff', null, jsonb_build_object('record_type', 'thread', 'record_id', %2$L)),
    public.can_see_thread_audit_row('attachments', '0f000000-0000-4000-8000-0000000000ff', null, jsonb_build_object('record_type', 'brand', 'record_id', %2$L)),
    public.can_see_thread_audit_row('attachments', '0f000000-0000-4000-8000-0000000000ff', null, null),
    public.can_see_thread_audit_row('tasks', null, null, null),
    public.can_see_thread_audit_row(null, null, null, null)]::text[], ' ') $q$,
    pg_temp.id('task'), pg_temp.id('person'), pg_temp.id('m_person'), pg_temp.id('m_task'))),
  'true false false true false false false false true false false false true false true true',
  'H-1: can_see_thread_audit_row maps each table to its remark (live row, else the images) and fails closed when none is found');
select is((select p.qual collate "default" from pg_policies p
           where p.schemaname = 'public' and p.tablename = 'audit_log' and p.policyname = 'audit_log_select'),
  '((( SELECT is_top() AS is_top) OR (table_name IN ( SELECT private.reach_audit_tables() AS reach_audit_tables))) AND ((COALESCE(table_name, ''''::text) <> ALL (ARRAY[''threads''::text, ''thread_messages''::text, ''thread_participants''::text, ''message_reactions''::text, ''attachments''::text, ''reviews''::text, ''performance_reviews''::text, ''hr_requests''::text])) OR ( SELECT can_read_audit_content(audit_log.id) AS can_read_audit_content)))',
  'H-1: audit_log_select is P1-T04p''s predicate (02c, the Portal Admin''s tables as one set since P1-T04q 02d) AND, for the five remark tables, reviews, performance_reviews and hr_requests, can_read_audit_content(id), which holds 07c''s remark check (P1-T04b 05d; restated by P1-T04q 02d; the Business Head beside the Founder since P2-T11)');
select is(
  (select array[p.prosecdef::text, p.provolatile::text, array_to_string(p.proconfig, ','),
                has_function_privilege('anon', p.oid, 'EXECUTE')::text, has_function_privilege('public', p.oid, 'EXECUTE')::text,
                has_function_privilege('authenticated', p.oid, 'EXECUTE')::text]
   from pg_proc p where p.oid = to_regprocedure('public.can_see_thread_audit_row(text, uuid, jsonb, jsonb)')),
  array['true', 's', 'search_path=public, pg_temp', 'false', 'false', 'false'],
  'H-1: can_see_thread_audit_row is definer, stable, search_path set; not executable by anon, PUBLIC or authenticated (P1-T04b, security R2-L1)');

-- =====================================================================================================
-- L-1: the opening message is the raiser's
-- =====================================================================================================
-- c1, c2: the TL inserts an instruction for the Employee on KG-1001 without a message (threads_insert
-- allows it). c3: the TL does the same and then writes first. c4: start_thread.
insert into ids values ('c1', '0c100000-0000-4000-8000-000000000001'), ('c2', '0c100000-0000-4000-8000-000000000002'),
                       ('c3', '0c100000-0000-4000-8000-000000000003');
select is(array[
    pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.threads (id, record_type, record_id, page_key, type, assignee_id)
      values ('0c100000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction', 'a0000000-0000-4000-8000-000000000010') $q$),
    pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.threads (id, record_type, record_id, page_key, type, assignee_id)
      values ('0c100000-0000-4000-8000-000000000002', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction', 'a0000000-0000-4000-8000-000000000010') $q$),
    pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.threads (id, record_type, record_id, page_key, type, assignee_id)
      values ('0c100000-0000-4000-8000-000000000003', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction', 'a0000000-0000-4000-8000-000000000010') $q$),
    pg_temp.got($q$ select count(*)::text from public.notifications where thread_id::text like '0c100000-%' $q$)],
  array['ok', 'ok', 'ok', '0'], 'fixture: three instructions inserted without a message; nobody is told yet');
-- C1: a reader (the Founder) writes first.
select is(array[
    pg_temp.act('a0000000-0000-4000-8000-000000000001', $q$ insert into public.thread_messages (thread_id, author_id, body)
      values ('0c100000-0000-4000-8000-000000000001', public.current_person_id(), 'The Founder writes first') $q$),
    pg_temp.got($q$ select coalesce(string_agg(n.kind || ' ' || n.reason || ' ' || n.recipient_id, ' | ' order by n.recipient_id), 'none')
                    from public.notifications n where n.thread_id = '0c100000-0000-4000-8000-000000000001' $q$),
    pg_temp.got($q$ select count(*)::text from public.notifications n
                    where n.thread_id = '0c100000-0000-4000-8000-000000000001' and (n.kind = 'remark_assigned' or n.title ~ 'assigned you') $q$),
    pg_temp.got($q$ select status::text from public.threads where id = '0c100000-0000-4000-8000-000000000001' $q$)],
  array['ok', 'remark_reply reply a0000000-0000-4000-8000-000000000009 | remark_reply reply a0000000-0000-4000-8000-000000000010', '0', 'open'],
  'L-1: a reader''s first message is a reply: the raiser and the owner are told "replied", nobody gets "assigned you" in the reader''s name');
-- C2: the owner (the Employee) writes first.
select is(array[
    pg_temp.act('a0000000-0000-4000-8000-000000000010', $q$ insert into public.thread_messages (thread_id, author_id, body)
      values ('0c100000-0000-4000-8000-000000000002', public.current_person_id(), 'Done, see the link') $q$),
    pg_temp.got($q$ select status::text from public.threads where id = '0c100000-0000-4000-8000-000000000002' $q$),
    pg_temp.got($q$ select coalesce(string_agg(n.kind || ' ' || n.reason || ' ' || n.recipient_id, ' | ' order by n.recipient_id), 'none')
                    from public.notifications n where n.thread_id = '0c100000-0000-4000-8000-000000000002' $q$)],
  array['ok', 'answered', 'remark_reply reply a0000000-0000-4000-8000-000000000009'],
  'L-1: the owner''s first message is an owner reply: answered (the overdue clock stops) and the raiser is told');
-- C3 (control, both rounds): the raiser writes first on a remark inserted without a message.
select is(array[
    pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (thread_id, author_id, body)
      values ('0c100000-0000-4000-8000-000000000003', public.current_person_id(), 'Please do X') $q$),
    pg_temp.got($q$ select status::text from public.threads where id = '0c100000-0000-4000-8000-000000000003' $q$),
    pg_temp.got($q$ select coalesce(string_agg(n.kind || ' ' || n.reason || ' ' || n.recipient_id, ' | ' order by n.recipient_id), 'none')
                    from public.notifications n where n.thread_id = '0c100000-0000-4000-8000-000000000003' $q$)],
  array['ok', 'open', 'remark_assigned assigned a0000000-0000-4000-8000-000000000010'],
  'control: the raiser''s first message opens it: open, and the owner gets exactly one "assigned you"');
-- C4 (control, both rounds): start_thread, then the owner replies.
insert into ids values ('c4', pg_temp.val('a0000000-0000-4000-8000-000000000009', $q$
  select public.start_thread('task', 'd0000000-0000-4000-8000-000000000001', 'tasks', null, 'question',
                             'Why did this slip?', 'a0000000-0000-4000-8000-000000000010')::text $q$)::uuid);
select is(array[
    pg_temp.got(format($q$ select status::text from public.threads where id = %L $q$, pg_temp.id('c4'))),
    pg_temp.got(format($q$ select string_agg(n.kind || ' ' || n.recipient_id, ' | ') from public.notifications n where n.thread_id = %L $q$, pg_temp.id('c4'))),
    pg_temp.act('a0000000-0000-4000-8000-000000000010', format($q$ insert into public.thread_messages (thread_id, author_id, body)
      values (%L, public.current_person_id(), 'The client moved the date') $q$, pg_temp.id('c4'))),
    pg_temp.got(format($q$ select status::text from public.threads where id = %L $q$, pg_temp.id('c4')))],
  array['open', 'remark_assigned a0000000-0000-4000-8000-000000000010', 'ok', 'answered'],
  'control: start_thread opens it (one "assigned you" to the owner); the owner''s reply answers it');
select is(pg_temp.got(format($q$ select status::text from public.threads where id = %L $q$, pg_temp.id('person'))),
  'open', 'control: HR''s self-owned person remark stayed open after HR''s own opening message (round 1 apply fix)');

-- =====================================================================================================
-- L-2: reopened -> resolved
-- =====================================================================================================
-- r: the TL's instruction to the Employee on KG-1001 (c4's twin), resolved by the TL; the DMH (a reader,
-- not in the remark) watches and reopens it, as docs/03 §1 allows ("anyone in the thread reopens").
insert into ids values ('r', pg_temp.val('a0000000-0000-4000-8000-000000000009', $q$
  select public.start_thread('task', 'd0000000-0000-4000-8000-000000000001', 'tasks', null, 'instruction',
                             'R2-L2 opening text', 'a0000000-0000-4000-8000-000000000010')::text $q$)::uuid);
insert into ids select 'm_r', m.id from public.thread_messages m where m.thread_id = pg_temp.id('r') and m.kind = 'message';
select is(array[
    pg_temp.act('a0000000-0000-4000-8000-000000000009', format($q$ update public.threads set status = 'resolved' where id = %L $q$, pg_temp.id('r'))),
    pg_temp.act('a0000000-0000-4000-8000-000000000003', format($q$ insert into public.thread_participants (thread_id, person_id, role)
      values (%L, public.current_person_id(), 'watcher') $q$, pg_temp.id('r'))),
    pg_temp.act('a0000000-0000-4000-8000-000000000003', format($q$ update public.threads set status = 'reopened' where id = %L $q$, pg_temp.id('r'))),
    pg_temp.got(format($q$ select status::text from public.threads where id = %L $q$, pg_temp.id('r')))],
  array['ok', 'ok', 'ok', 'reopened'],
  'control (docs/03 §1): a reader who watches may still reopen a resolved remark');
select is(pg_temp.matrix(format($q$ update public.threads set status = 'resolved' where id = %L $q$, pg_temp.id('r'))),
  pg_temp.want('1 1 1 42501 0 0 0 42501 1 42501 0 0 0 0'),
  'L-2: reopened -> resolved: the raiser or a manager of the record''s owner, as from open (round 1: nobody) (Q-35: the Operations Head too)');
select is(array[
    pg_temp.val('a0000000-0000-4000-8000-000000000009', format($q$ select can_resolve || ' ' || can_reopen from public.thread_rights(%L) $q$, pg_temp.id('r'))),
    pg_temp.val('a0000000-0000-4000-8000-000000000010', format($q$ select can_resolve || ' ' || can_mark_done from public.thread_rights(%L) $q$, pg_temp.id('r'))),
    pg_temp.val('a0000000-0000-4000-8000-000000000003', format($q$ select can_resolve || ' ' || can_reopen from public.thread_rights(%L) $q$, pg_temp.id('r')))],
  array['true false', 'false true', 'true false'],
  'L-2: thread_rights on the reopened remark: the TL and the DMH may resolve it; the owner may mark it done');

-- =====================================================================================================
-- I-5: no edits once a remark is closed
-- =====================================================================================================
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009', format($q$ update public.thread_messages set body = 'edited while reopened' where id = %L $q$, pg_temp.id('m_r'))),
  '42501', 'the opening message of a reopened remark keeps its wording (P5); a reply is edited while it is open, below');
select is(array[
    pg_temp.act('a0000000-0000-4000-8000-000000000009', format($q$ update public.threads set status = 'resolved' where id = %L $q$, pg_temp.id('r'))),
    pg_temp.got(format($q$ select status::text from public.threads where id = %L $q$, pg_temp.id('r'))),
    pg_temp.got(format($q$ select string_agg(m.body, ' / ' order by m.body) from public.thread_messages m
                           where m.thread_id = %L and m.system_event = 'resolved' $q$, pg_temp.id('r')))],
  array['ok', 'resolved', 'Isha T. resolved this. / Isha T. resolved this.'],
  'L-2: the TL resolves the reopened remark, with a system line (round 1: 42501)');
select is(pg_temp.act('a0000000-0000-4000-8000-000000000009', format($q$ update public.thread_messages set body = 'rewritten after resolve' where id = %L $q$, pg_temp.id('m_r'))),
  '42501: This remark is resolved or cancelled, so its messages can no longer be edited (docs/03 §1)',
  'I-5: the author cannot edit a message of a resolved remark');
select is(array[
    pg_temp.got(format($q$ select body || ' | ' || coalesce(original_body, '-') from public.thread_messages where id = %L $q$, pg_temp.id('m_r'))),
    pg_temp.run_as('a0000000-0000-4000-8000-000000000009', format($q$ update public.thread_messages set removed_at = now() where id = %L $q$, pg_temp.id('m_r')))],
  array['R2-L2 opening text | -', '1'],
  'I-5: the message stands as written (the reopened edit above was rolled back); removing it stays possible (the audit log keeps the text)');
insert into ids values ('x', pg_temp.val('a0000000-0000-4000-8000-000000000009', $q$
  select public.start_thread('task', 'd0000000-0000-4000-8000-000000000001', 'tasks', null, 'instruction',
                             'R2-I5 to be cancelled', 'a0000000-0000-4000-8000-000000000010')::text $q$)::uuid);
select is(array[
    pg_temp.run_as('a0000000-0000-4000-8000-000000000009', format($q$ update public.thread_messages set body = 'edited while open' where thread_id = %L and kind = 'message' $q$, pg_temp.id('x'))),
    pg_temp.act('a0000000-0000-4000-8000-000000000009', format($q$ update public.threads set status = 'cancelled' where id = %L $q$, pg_temp.id('x'))),
    pg_temp.run_as('a0000000-0000-4000-8000-000000000009', format($q$ update public.thread_messages set body = 'edited after cancel' where thread_id = %L and kind = 'message' $q$, pg_temp.id('x')))],
  array['1', 'ok', '42501'],
  'I-5: edits are allowed while open (control) and refused once cancelled');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000010', format($q$ update public.thread_messages set body = 'edited while answered' where thread_id = %L and author_id = public.current_person_id() $q$, pg_temp.id('c4'))),
  '1', 'control: the owner edits their reply while the remark is answered');

-- =====================================================================================================
-- I-3: a recipient changes only their inbox state
-- =====================================================================================================
insert into ids select 'n', n.id from public.notifications n
where n.thread_id = pg_temp.id('c4') and n.recipient_id = 'a0000000-0000-4000-8000-000000000010' and n.kind = 'remark_assigned';
create function pg_temp.set_n(p uuid, setlist text) returns text language sql as $$
  select pg_temp.run_as(p, format('update public.notifications set %s where id = %L', setlist, pg_temp.id('n')));
$$;
select is(array[
    pg_temp.set_n('a0000000-0000-4000-8000-000000000010', 'read_at = now()'),
    pg_temp.set_n('a0000000-0000-4000-8000-000000000010', 'seen_at = now()'),
    pg_temp.set_n('a0000000-0000-4000-8000-000000000010', 'done_at = now()'),
    pg_temp.set_n('a0000000-0000-4000-8000-000000000010', $s$snoozed_until = now() + interval '1 hour'$s$),
    pg_temp.set_n('a0000000-0000-4000-8000-000000000010', 'read_at = now(), seen_at = now(), done_at = now(), snoozed_until = null')],
  array['1', '1', '1', '1', '1'],
  'control: the recipient marks their notification read, seen, done and snoozed');
select is(array[
    pg_temp.set_n('a0000000-0000-4000-8000-000000000010', $s$title = 'x'$s$),
    pg_temp.set_n('a0000000-0000-4000-8000-000000000010', $s$body = 'R2 forged preview'$s$),
    pg_temp.set_n('a0000000-0000-4000-8000-000000000010', $s$link_query = 'thread=x'$s$),
    pg_temp.set_n('a0000000-0000-4000-8000-000000000010', $s$link_path = '/x'$s$),
    pg_temp.set_n('a0000000-0000-4000-8000-000000000010', $s$kind = 'digest'$s$),
    pg_temp.set_n('a0000000-0000-4000-8000-000000000010', 'thread_id = null'),
    pg_temp.set_n('a0000000-0000-4000-8000-000000000010', $s$group_key = 'x'$s$),
    pg_temp.set_n('a0000000-0000-4000-8000-000000000010', $s$priority = 'low'$s$),
    pg_temp.set_n('a0000000-0000-4000-8000-000000000010', 'push_sent_at = now()'),
    pg_temp.set_n('a0000000-0000-4000-8000-000000000010', 'read_at = now(), body = null')],
  array['42501', '42501', '42501', '42501', '42501', '42501', '42501', '42501', '42501', '42501'],
  'I-3: the recipient cannot rewrite the title, body, link, kind, remark, group, priority or delivery stamps (round 1: all 1)');
select is(array[pg_temp.set_n('a0000000-0000-4000-8000-000000000009', 'read_at = now()'),
                pg_temp.set_n('a0000000-0000-4000-8000-000000000001', 'read_at = now()')],
  array['0', '0'], 'control: someone else''s notification is not theirs to change (notifications_update)');
select is(
  array(select a.attname::text from pg_attribute a
        where a.attrelid = 'public.notifications'::regclass and a.attnum > 0 and not a.attisdropped
          and has_column_privilege('authenticated', a.attrelid, a.attnum, 'UPDATE') order by 1),
  '{done_at,read_at,seen_at,snoozed_until}'::text[],
  'I-3: authenticated may UPDATE exactly read_at, seen_at, done_at and snoozed_until of notifications (no table-level UPDATE)');
select is(array[
    pg_temp.val('a0000000-0000-4000-8000-000000000010', format('select public.mark_threads_read(array[%L::uuid])::text', pg_temp.id('c4'))),
    pg_temp.got(format($q$ select (read_at is not null and seen_at is not null)::text from public.notifications where id = %L $q$, pg_temp.id('n')))],
  array['1', 'true'], 'control: mark_threads_read still marks the remark''s notifications read');
update public.thread_messages set created_at = now() - interval '1 minute' where thread_id = '0c100000-0000-4000-8000-000000000003';
-- The removed-message preview blanking (round 1 I-3's other half): the worker still clears it.
select is(array[
    pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ insert into public.thread_messages (thread_id, author_id, body)
      values ('0c100000-0000-4000-8000-000000000003', public.current_person_id(), 'R2 preview to remove') $q$),
    pg_temp.got($q$ select count(*)::text from public.notifications n
                    where n.thread_id = '0c100000-0000-4000-8000-000000000003' and n.body = 'R2 preview to remove' $q$),
    pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$ update public.thread_messages set removed_at = now()
      where thread_id = '0c100000-0000-4000-8000-000000000003' and body = 'R2 preview to remove' $q$),
    pg_temp.got($q$ select count(*)::text from public.notifications n
                    where n.thread_id = '0c100000-0000-4000-8000-000000000003' and n.body = 'R2 preview to remove' $q$)],
  array['ok', '1', 'ok', '0'], 'control: a removed message''s notification previews are still blanked by the worker');

select * from finish();
rollback;

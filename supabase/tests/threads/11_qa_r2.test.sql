-- P1-T09 round 2: the QA round 1 findings (orchestration/reports/P1-T09-qa.md).
--   I-3  page remarks on tasks and updates follow docs/04 §3: tasks is "Tasks and projects" (not HR, Talent
--        or Finance), updates is "Daily updates" (Talent and Finance write their own; HR sees only
--        "submitted or missing", so no HR).
--   QA section 5 survivors, one killing test each (the QA's mutant in brackets):
--        M11 no reaction on a system line; M19 the owner's reply on a reopened remark answers it;
--        M20 a self-owned remark stays answered on the owner's next message; M21 an owner mentioned in the
--        opening message is told once (N4); M32 auto-resolve waits 3 working days, not 2 (N7); M34 the
--        reply-by of an instruction or question is the next working day, of feedback or a decision 2;
--        M39 no upload into a resolved or cancelled remark; M40 an escalation does not pull in a manager
--        who cannot read the record.
--   QA round 2 survivor N08: on a remark with no raiser (a job's), the first message is the opening.
-- Every block has a control that fails on 734940a (round 1) or under its mutant, and controls that pass.
begin;
select plan(15);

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

-- =====================================================================================================
-- I-3: page reach of tasks and updates (docs/04 §3 wins over nav.ts)
-- =====================================================================================================
select is(array[pg_temp.matrix($q$ select 1 where public.can_see_thread_record('page', null, 'tasks') $q$),
                pg_temp.matrix($q$ select 1 where public.can_see_thread_record('page', null, 'updates') $q$)],
  array[pg_temp.want('1 1 1 1 1 1 1 1 1 1 0 0 0 0'), pg_temp.want('1 1 1 1 1 1 1 1 1 1 0 1 1 0')],
  'I-3: page tasks: the roles with Tasks and projects; page updates: the roles with Daily updates, not HR (round 1: HR, Talent and Finance on both)');
insert into public.threads (id, record_type, page_key, type) values
  ('0b100000-0000-4000-8000-000000000001', 'page', 'tasks', 'note'),
  ('0b100000-0000-4000-8000-000000000002', 'page', 'updates', 'note');
insert into public.thread_messages (thread_id, author_id, body) values
  ('0b100000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'R2-TASKS-PAGE note'),
  ('0b100000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'R2-UPDATES-PAGE note');
select is(array[pg_temp.matrix($q$ select 1 from public.thread_messages where body = 'R2-TASKS-PAGE note' $q$),
                pg_temp.matrix($q$ select 1 from public.thread_messages where body = 'R2-UPDATES-PAGE note' $q$)],
  array[pg_temp.want('1 1 1 1 1 1 1 1 1 1 0 0 0 0'), pg_temp.want('1 1 1 1 1 1 1 1 1 1 0 1 1 0')],
  'I-3: the page notes themselves are read by exactly those roles');
select is(pg_temp.matrix($q$ insert into public.threads (record_type, page_key, type) values ('page', 'tasks', 'note') $q$),
  pg_temp.want('1 1 1 1 1 1 1 1 1 1 42501 42501 42501 42501'), 'I-3: HR, Talent and Finance cannot start a remark on the tasks page');
select is(array[pg_temp.matrix($q$ select 1 where public.can_see_thread_record('page', null, 'calendar') $q$),
                pg_temp.matrix($q$ select 1 where public.can_see_thread_record('page', null, 'hiring') $q$)],
  array[pg_temp.everyone('1'), pg_temp.want('1 1 0 0 0 0 0 0 1 0 1 1 0 0')],
  'control: calendar (everyone) and hiring (TL, HR, Talent) are unchanged');

-- =====================================================================================================
-- M19 and M11: a reopened remark answered by its owner; no reaction on its system lines
-- =====================================================================================================
insert into ids values ('r19', pg_temp.val('a0000000-0000-4000-8000-000000000009', $q$
  select public.start_thread('task', 'd0000000-0000-4000-8000-000000000001', 'tasks', null, 'instruction',
                             'Please add the captions', 'a0000000-0000-4000-8000-000000000010')::text $q$)::uuid);
select is(array[
    pg_temp.act('a0000000-0000-4000-8000-000000000010', format($q$ update public.threads set status = 'done_check' where id = %L $q$, pg_temp.id('r19'))),
    pg_temp.act('a0000000-0000-4000-8000-000000000009', format($q$ update public.threads set status = 'reopened' where id = %L $q$, pg_temp.id('r19'))),
    pg_temp.got(format($q$ select status::text from public.threads where id = %L $q$, pg_temp.id('r19'))),
    pg_temp.act('a0000000-0000-4000-8000-000000000010', format($q$ insert into public.thread_messages (thread_id, author_id, body)
      values (%L, public.current_person_id(), 'Captions added now') $q$, pg_temp.id('r19'))),
    pg_temp.got(format($q$ select status::text from public.threads where id = %L $q$, pg_temp.id('r19')))],
  array['ok', 'ok', 'reopened', 'ok', 'answered'],
  'M19: the owner''s reply on a reopened remark answers it (reopened -> answered)');
insert into ids select 'm19_sys', m.id from public.thread_messages m
  where m.thread_id = pg_temp.id('r19') and m.kind = 'system' and m.system_event = 'done_check';
insert into ids select 'm19_msg', m.id from public.thread_messages m
  where m.thread_id = pg_temp.id('r19') and m.kind = 'message' order by m.created_at limit 1;
select is(array[pg_temp.matrix(format($q$ insert into public.message_reactions (message_id, person_id, emoji)
                  values (%L, public.current_person_id(), 'ack') $q$, pg_temp.id('m19_sys'))),
                pg_temp.matrix(format($q$ insert into public.message_reactions (message_id, person_id, emoji)
                  values (%L, public.current_person_id(), 'ack') $q$, pg_temp.id('m19_msg')))],
  array[pg_temp.everyone('42501'), pg_temp.want('1 1 1 1 42501 42501 42501 1 1 1 42501 42501 42501 42501')],
  'M11: nobody reacts to a system line; the remark''s readers react to a person''s message (control) (Q-35: the Operations Head too)');

-- =====================================================================================================
-- M20: a remark its raiser owns (HR on a person) stays answered on the owner's next message
-- =====================================================================================================
insert into ids values ('r20', pg_temp.val('a0000000-0000-4000-8000-000000000011', $q$
  select public.start_thread('person', 'a0000000-0000-4000-8000-000000000010', 'people', null, 'feedback',
                             'Notes from the check-in', 'a0000000-0000-4000-8000-000000000011')::text $q$)::uuid);
select is(array[
    pg_temp.got(format($q$ select status::text from public.threads where id = %L $q$, pg_temp.id('r20'))),
    pg_temp.act('a0000000-0000-4000-8000-000000000011', format($q$ insert into public.thread_messages (thread_id, author_id, body)
      values (%L, public.current_person_id(), 'Second note') $q$, pg_temp.id('r20'))),
    pg_temp.got(format($q$ select status::text from public.threads where id = %L $q$, pg_temp.id('r20'))),
    pg_temp.act('a0000000-0000-4000-8000-000000000011', format($q$ insert into public.thread_messages (thread_id, author_id, body)
      values (%L, public.current_person_id(), 'Third note') $q$, pg_temp.id('r20'))),
    pg_temp.got(format($q$ select status::text from public.threads where id = %L $q$, pg_temp.id('r20')))],
  array['open', 'ok', 'answered', 'ok', 'answered'],
  'M20: a self-owned remark: open after the opening, answered after the owner''s reply, still answered after the next one');

-- =====================================================================================================
-- M21: the owner mentioned in the opening message is told once (N4); another mentioned reader once too
-- =====================================================================================================
insert into ids values ('r21', pg_temp.val('a0000000-0000-4000-8000-000000000009', $q$
  select public.start_thread('task', 'd0000000-0000-4000-8000-000000000001', 'tasks', null, 'instruction',
                             'Over to you, see the brief', 'a0000000-0000-4000-8000-000000000010', null, null,
                             '{a0000000-0000-4000-8000-000000000010,a0000000-0000-4000-8000-000000000008}')::text $q$)::uuid);
select is(pg_temp.got(format($q$ select string_agg(u.who || ' ' || n.kind, ', ' order by u.n, n.kind) from public.notifications n
                                 join pg_temp.users u on u.id = n.recipient_id where n.thread_id = %L $q$, pg_temp.id('r21'))),
  'am remark_mention, emp remark_assigned',
  'M21: the owner mentioned in the opening gets exactly one notification (remark_assigned, no remark_mention); the AM is told of the mention');

-- =====================================================================================================
-- M32: auto-resolve after 3 working days in done_check, not 2 (N7)
-- =====================================================================================================
insert into ids values ('r32', pg_temp.val('a0000000-0000-4000-8000-000000000009', $q$
  select public.start_thread('task', 'd0000000-0000-4000-8000-000000000001', 'tasks', null, 'instruction',
                             'Please send the final file', 'a0000000-0000-4000-8000-000000000010')::text $q$)::uuid);
select is(pg_temp.act('a0000000-0000-4000-8000-000000000010', format($q$ update public.threads set status = 'done_check' where id = %L $q$, pg_temp.id('r32'))),
  'ok', 'M32 fixture: the owner marks the remark done');
-- latest_before(days): the latest whole hour before now() from which `days` working days have passed.
create function pg_temp.latest_before(days int) returns timestamptz language plpgsql as $$
declare
  x timestamptz;
begin
  for i in 1..24 * 60 loop
    x := date_trunc('hour', now()) - make_interval(hours => i);
    if work.add_working_hours(x, days * work.day_hours()) <= now() then
      return x;
    end if;
  end loop;
  raise exception 'no such time in 60 days';
end $$;
-- Move every message of the remark back so that its done_check line is at t (the order is kept).
create function pg_temp.done_at(k text, t timestamptz) returns void language sql as $$
  update public.thread_messages m set created_at = m.created_at - (
    (select max(s.created_at) from public.thread_messages s
     where s.thread_id = pg_temp.id(k) and s.kind = 'system' and s.system_event = 'done_check') - t)
  where m.thread_id = pg_temp.id(k);
$$;
select pg_temp.done_at('r32', pg_temp.latest_before(2));
select is(array[threads.auto_resolve()::text, pg_temp.got(format($q$ select status::text from public.threads where id = %L $q$, pg_temp.id('r32')))],
  array['0', 'done_check'], 'M32: marked done 2 working days ago (and less than 3): not resolved yet');
select pg_temp.done_at('r32', pg_temp.latest_before(3));
select is(array[threads.auto_resolve()::text, pg_temp.got(format($q$ select status::text from public.threads where id = %L $q$, pg_temp.id('r32')))],
  array['1', 'resolved'], 'control: marked done 3 working days ago: resolved automatically');

-- =====================================================================================================
-- M39: uploads only into a remark that is still open, answered, done-check or reopened
-- =====================================================================================================
insert into ids values ('r39', pg_temp.val('a0000000-0000-4000-8000-000000000009', $q$
  select public.start_thread('task', 'd0000000-0000-4000-8000-000000000001', 'tasks', null, 'question',
                             'Which size?', 'a0000000-0000-4000-8000-000000000010')::text $q$)::uuid);
create function pg_temp.upload_ok(k text) returns text language sql as $$
  select pg_temp.val('a0000000-0000-4000-8000-000000000010',
    format($q$ select public.can_upload_thread_file(%L)::text $q$, 'thread/' || pg_temp.id(k) || '/0a390000-0000-4000-8000-000000000001/file.pdf'));
$$;
select is(array[pg_temp.upload_ok('r39'),
                pg_temp.act('a0000000-0000-4000-8000-000000000009', format($q$ update public.threads set status = 'cancelled' where id = %L $q$, pg_temp.id('r39'))),
                pg_temp.upload_ok('r39'), pg_temp.upload_ok('r32'), pg_temp.upload_ok('r19')],
  array['true', 'ok', 'false', 'false', 'true'],
  'M39: the owner may upload into an open remark (control) but not once it is cancelled or resolved; an answered one still takes files');

-- =====================================================================================================
-- M40: an escalation pulls in the owner's manager only if the manager can read the record
-- =====================================================================================================
insert into ids values ('r40', pg_temp.val('a0000000-0000-4000-8000-000000000011', $q$
  select public.start_thread('person', 'a0000000-0000-4000-8000-000000000010', 'people', null, 'escalation',
                             'Needs attention today', 'a0000000-0000-4000-8000-000000000011')::text $q$)::uuid);
insert into ids values ('r40c', pg_temp.val('a0000000-0000-4000-8000-000000000008', $q$
  select public.start_thread('task', 'd0000000-0000-4000-8000-000000000001', 'tasks', null, 'escalation',
                             'The client is waiting', 'a0000000-0000-4000-8000-000000000010')::text $q$)::uuid);
select is(array[pg_temp.got(format($q$ select string_agg(u.who || ' ' || tp.role, ', ' order by u.n) from public.thread_participants tp
                                       join pg_temp.users u on u.id = tp.person_id where tp.thread_id = %L $q$, pg_temp.id('r40'))),
                pg_temp.got(format($q$ select string_agg(u.who || ' ' || tp.role, ', ' order by u.n) from public.thread_participants tp
                                       join pg_temp.users u on u.id = tp.person_id where tp.thread_id = %L $q$, pg_temp.id('r40c'))),
                pg_temp.got(format($q$ select count(*)::text from public.notifications n where n.thread_id = %L
                                       and n.recipient_id = 'a0000000-0000-4000-8000-000000000002' $q$, pg_temp.id('r40')))],
  array['hr raiser', 'am raiser, tl watcher, emp assignee', '0'],
  'M40: HR''s escalation on a person record does not pull in HR''s manager (the BH cannot read it) and tells them nothing; on a task the Employee''s manager (TL) comes in (control)');

-- =====================================================================================================
-- M34: the default reply-by per type (docs/03 §1 Thread types)
-- =====================================================================================================
select is(pg_temp.val('a0000000-0000-4000-8000-000000000009', $q$
    select string_agg(t.ty || ' ' || coalesce(d.due_at::text, '-'), ', ' order by t.n)
    from unnest('{instruction,question,feedback,decision,note}'::public.thread_type[]) with ordinality t(ty, n),
         public.thread_defaults('task', 'd0000000-0000-4000-8000-000000000001', 'tasks', null, t.ty) d $q$),
  (select string_agg(t.ty || ' ' || coalesce(t.due::text, '-'), ', ' order by t.n) from (values
     (1, 'instruction', work.working_day_end(work.add_working_days(work.local_date(now()), 1, 'a0000000-0000-4000-8000-000000000010'))),
     (2, 'question', work.working_day_end(work.add_working_days(work.local_date(now()), 1, 'a0000000-0000-4000-8000-000000000010'))),
     (3, 'feedback', work.working_day_end(work.add_working_days(work.local_date(now()), 2, 'a0000000-0000-4000-8000-000000000010'))),
     (4, 'decision', work.working_day_end(work.add_working_days(work.local_date(now()), 2, 'a0000000-0000-4000-8000-000000000010'))),
     (5, 'note', null::timestamptz)) t(n, ty, due)),
  'M34: reply-by: instruction and question the end of the owner''s next working day, feedback and decision 2 working days, a note none');

-- =====================================================================================================
-- N08 (QA round 2): a remark with no raiser (written by a job, nobody signed in) is opened by whoever
-- writes its first message: the owner is told "assigned you", not "replied"
-- =====================================================================================================
insert into public.threads (id, record_type, record_id, page_key, type, assignee_id) values
  ('0b080000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'instruction',
   'a0000000-0000-4000-8000-000000000010');
select is(array[
    pg_temp.got($q$ select string_agg(tp.role::text, ',' order by tp.role) from public.thread_participants tp
                   where tp.thread_id = '0b080000-0000-4000-8000-000000000001' $q$),
    pg_temp.act('a0000000-0000-4000-8000-000000000008', $q$ insert into public.thread_messages (thread_id, author_id, body)
      values ('0b080000-0000-4000-8000-000000000001', public.current_person_id(), 'Opening from the AM') $q$),
    pg_temp.got($q$ select string_agg(u.who || ' ' || n.kind, ', ' order by u.n, n.kind) from public.notifications n
                   join pg_temp.users u on u.id = n.recipient_id where n.thread_id = '0b080000-0000-4000-8000-000000000001' $q$),
    pg_temp.got($q$ select status::text from public.threads where id = '0b080000-0000-4000-8000-000000000001' $q$)],
  array['assignee', 'ok', 'emp remark_assigned', 'open'],
  'N08: a remark without a raiser: the first message (the AM''s) is its opening, so the owner gets remark_assigned and it stays open');

select * from finish();
rollback;

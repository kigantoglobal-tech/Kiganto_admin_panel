-- P1-T16: promote a remark's message to a task or a decision (public.promote_thread, docs/03 §3,
-- docs/02 F22), and blockers.resolved_at (spec @sys). Migration 20261223176000_08_handoffs_blockers_decisions.
-- Seed people a0..01 Founder, 02 BH, 08 AM, 09 TL social media, 10 employee, 11 HR, 06 sales executive.
-- Seed task KG-1001 (d0..01): social media, assignee the employee, brand Demo Foods.
begin;
select plan(53);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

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
-- One value read as that person ('ERR <sqlstate>' on an error).
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := 'ERR ' || sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- promote_thread as that person, kept: 'kind key created' or the SQLSTATE.
create function pg_temp.promote(p uuid, msg uuid, kind text, extra text default '') returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute format('select r.record_type || '' '' || coalesce(r.record_key, ''-'') || '' '' || r.created::text
                    from public.promote_thread(%L, %L %s) r', msg, kind, extra) into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- ---- Fixtures: three remarks, written as their raisers ---------------------------------------------
-- R1: the Team Lead's question on KG-1001 (owner: the task's assignee, the employee).
select is(pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$
  insert into public.threads (id, record_type, record_id, page_key, type)
  values ('16000000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000001', 'tasks', 'question') $q$)
  || ' ' || pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$
  insert into public.thread_messages (id, thread_id, author_id, body)
  values ('16100000-0000-4000-8000-000000000001', '16000000-0000-4000-8000-000000000001', public.current_person_id(),
          'Get the logo files from the client
They are needed for the March posts') $q$),
  'ok ok', 'fixture R1: the Team Lead asks a question on KG-1001');
-- R2: the AM's decision remark on the brand Demo Foods.
select is(pg_temp.act('a0000000-0000-4000-8000-000000000008', $q$
  insert into public.threads (id, record_type, record_id, page_key, type)
  values ('16000000-0000-4000-8000-000000000002', 'brand', 'b0000000-0000-4000-8000-000000000001', 'brand:demo-foods', 'decision') $q$)
  || ' ' || pg_temp.act('a0000000-0000-4000-8000-000000000008', $q$
  insert into public.thread_messages (id, thread_id, author_id, body)
  values ('16100000-0000-4000-8000-000000000002', '16000000-0000-4000-8000-000000000002', public.current_person_id(),
          'Raise the Demo Foods retainer from April?') $q$),
  'ok ok', 'fixture R2: the AM opens a decision remark on Demo Foods');
-- R3: HR's note on a person (HR content only).
select is(pg_temp.act('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.threads (id, record_type, record_id, page_key, type)
  values ('16000000-0000-4000-8000-000000000003', 'person', 'a0000000-0000-4000-8000-000000000010', 'people', 'note') $q$)
  || ' ' || pg_temp.act('a0000000-0000-4000-8000-000000000011', $q$
  insert into public.thread_messages (id, thread_id, author_id, body)
  values ('16100000-0000-4000-8000-000000000003', '16000000-0000-4000-8000-000000000003', public.current_person_id(),
          'Private note about leave') $q$),
  'ok ok', 'fixture R3: HR writes a note on a person');

-- ---- Promote to a task -----------------------------------------------------------------------------
select matches(pg_temp.promote('a0000000-0000-4000-8000-000000000009', '16100000-0000-4000-8000-000000000001', 'task'),
  '^task KG-[0-9]+ true$', 'the Team Lead makes a task from the message: a new key, created');
select is(
  (select t.status::text || ' ' || t.source::text || ' ' || (t.source_ref = '16000000-0000-4000-8000-000000000001')::text
          || ' ' || (t.assigned_by = 'a0000000-0000-4000-8000-000000000009')::text
          || ' ' || (t.assignee_id = 'a0000000-0000-4000-8000-000000000010')::text
          || ' ' || (t.brand_id = 'b0000000-0000-4000-8000-000000000001')::text
          || ' ' || (t.department_id = (select department_id from public.tasks where key = 'KG-1001'))::text
   from public.tasks t where t.source_ref = '16000000-0000-4000-8000-000000000001'),
  'assigned remark true true true true true',
  'the task: assigned (P1-T14 rules), source remark, source_ref the remark, filed by the caller for the remark''s owner, brand and department copied');
select is(
  (select t.title || ' | ' || (t.description like 'Get the logo files%They are needed%')::text
   from public.tasks t where t.source_ref = '16000000-0000-4000-8000-000000000001'),
  'Get the logo files from the client | true', 'title is the message''s first line, description the message');
select is(
  (select (t.acknowledged_at, t.started_at, t.submitted_at, t.approved_at, t.first_pass) is null
   from public.tasks t where t.source_ref = '16000000-0000-4000-8000-000000000001'),
  true, 'no system times on the new task');
select is(
  (select t.due_at = th.due_at from public.tasks t, public.threads th
   where t.source_ref = th.id and th.id = '16000000-0000-4000-8000-000000000001'),
  true, 'the due date is the remark''s reply-by (docs/03 §3 copies the owner and due date)');
select is(
  (select count(*)::int || ' ' || min(m.author_id::text) || ' ' || min(m.body)
          || ' ' || min(m.attachments -> 0 ->> 'url') || ' ' || min(m.attachments -> 0 ->> 'message_id')
   from public.thread_messages m
   where m.thread_id = '16000000-0000-4000-8000-000000000001' and m.kind = 'system' and m.system_event = 'promoted_task'),
  (select '1 a0000000-0000-4000-8000-000000000009 Isha T. made task ' || t.key || ' from a message /tasks/' || t.key
          || ' 16100000-0000-4000-8000-000000000001'
   from public.tasks t where t.source_ref = '16000000-0000-4000-8000-000000000001'),
  'the remark gets one system line with the link, in the caller''s name');
select is(
  (select message_count from public.threads where id = '16000000-0000-4000-8000-000000000001'),
  1, 'the system line does not count as a message (badge counts unchanged)');

-- Idempotent per message and kind.
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000009', '16100000-0000-4000-8000-000000000001', 'task'),
  (select 'task ' || key || ' false' from public.tasks where source_ref = '16000000-0000-4000-8000-000000000001'),
  'a second promotion of the same message returns the same task, created = false');
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000002', '16100000-0000-4000-8000-000000000001', 'task'),
  (select 'task ' || key || ' false' from public.tasks where source_ref = '16000000-0000-4000-8000-000000000001'),
  'the same from someone else (the Business Head): still one task');
select is(
  (select count(*)::int from public.tasks where source_ref = '16000000-0000-4000-8000-000000000001')
  + (select count(*)::int from public.thread_messages
     where thread_id = '16000000-0000-4000-8000-000000000001' and kind = 'system'),
  2, 'one task and one system line after three calls');

-- Who may not.
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000011', '16100000-0000-4000-8000-000000000001', 'task'),
  '42501', 'HR does not read the remark on KG-1001: refused');
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000009', '16100000-0000-4000-8000-0000000000ff', 'task'),
  '42501', 'a message that does not exist: the same refusal');
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000009', '16100000-0000-4000-8000-000000000001', 'project'),
  '22023', 'only task or decision');
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000009', '16100000-0000-4000-8000-000000000001', 'decision'),
  '42501', 'a question remark does not become a decision (docs/02 F22)');
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000011', '16100000-0000-4000-8000-000000000003', 'task',
                          ', p_assignee_id => ''a0000000-0000-4000-8000-000000000011''::uuid'),
  '42501', 'HR''s person note never becomes a task (tasks: no HR reach; nothing filed)');
select is(
  (select count(*)::int from public.tasks where source_ref = '16000000-0000-4000-8000-000000000003'),
  0, 'nothing was filed from the person note');
select is(
  (select system_event from public.thread_messages
   where id = (select id from public.thread_messages where thread_id = '16000000-0000-4000-8000-000000000001' and kind = 'system')),
  'promoted_task', 'the system line kind');

-- No content leaks: a task read by people who do not read the remark is refused and undone.
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000002', '16100000-0000-4000-8000-000000000001', 'task',
                          ', p_assignee_id => ''a0000000-0000-4000-8000-000000000006''::uuid, p_department_id => (select id from public.departments where code = ''sales'')'),
  (select 'task ' || key || ' false' from public.tasks where source_ref = '16000000-0000-4000-8000-000000000001'),
  'a repeat with other fields still returns the first task (idempotent before any check of the new fields)');
select is(pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$
  insert into public.thread_messages (id, thread_id, author_id, body)
  values ('16100000-0000-4000-8000-000000000004', '16000000-0000-4000-8000-000000000001', public.current_person_id(),
          'Also book the shoot') $q$), 'ok', 'fixture: a second message on R1');
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000002', '16100000-0000-4000-8000-000000000004', 'task',
                          ', p_assignee_id => ''a0000000-0000-4000-8000-000000000006''::uuid, p_department_id => (select id from public.departments where code = ''sales'')'),
  '42501', 'the BH files it for the sales executive in Sales, who do not read KG-1001: refused (leak check)');
select is(
  (select count(*)::int from public.tasks where title = 'Also book the shoot')
  + (select count(*)::int from public.thread_messages
     where thread_id = '16000000-0000-4000-8000-000000000001' and kind = 'system'),
  1, 'the refused promotion wrote nothing (no task, no new system line)');
-- Round 2, security M-1: a reader who has never signed in (no login) counts as much as one who has.
-- Only the Founder, the BH (the caller) and the TL keep a login, and all three read the remark, so the
-- only people who would read the new Sales task without reading the remark have never signed in.
update public.people set auth_user_id = null
where id::text like 'a0000000-%' and id not in ('a0000000-0000-4000-8000-000000000001',
  'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000009');
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000002', '16100000-0000-4000-8000-000000000004', 'task',
                          ', p_assignee_id => ''a0000000-0000-4000-8000-000000000006''::uuid, p_department_id => (select id from public.departments where code = ''sales'')'),
  '42501', 'security M-1: the same refusal when the sales executive has never signed in');
select is(
  (select count(*)::int from public.people where auth_user_id is null and id = 'a0000000-0000-4000-8000-000000000006')
  + (select count(*)::int from public.people where auth_user_id is not null and auth_user_id <> id
       and id::text like 'a0000000-%'),
  1, 'the stand-in logins of the check were undone (the sales executive still has none; no seeded person got one)');
select is(
  (select count(*)::int from public.tasks where title = 'Also book the shoot'),
  0, 'and nothing was filed');
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
select matches(pg_temp.promote('a0000000-0000-4000-8000-000000000009', '16100000-0000-4000-8000-000000000004', 'task',
                               ', p_title => ''Book the March shoot'''),
  '^task KG-[0-9]+ true$', 'the same message as a task inside the department: made, with the typed title');

-- Round 2, QA D6: a CRLF message gives a title without the carriage return.
select is(pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$
  insert into public.thread_messages (id, thread_id, author_id, body)
  values ('16100000-0000-4000-8000-000000000005', '16000000-0000-4000-8000-000000000001', public.current_person_id(),
          E'Send the deck  \r\nby Friday') $q$), 'ok', 'fixture: a message written with CRLF');
select matches(pg_temp.promote('a0000000-0000-4000-8000-000000000009', '16100000-0000-4000-8000-000000000005', 'task'),
  '^task KG-[0-9]+ true$', 'the CRLF message becomes a task');
select is(
  (select '[' || t.title || ']' from public.tasks t
   where t.id = (select (m.attachments -> 0 ->> 'record_id')::uuid from public.thread_messages m
                 where m.thread_id = '16000000-0000-4000-8000-000000000001' and m.kind = 'system'
                   and m.attachments -> 0 ->> 'message_id' = '16100000-0000-4000-8000-000000000005')),
  '[Send the deck]', 'its title is the first line with no CR and no trailing spaces (QA D6)');

-- The closing step only links a record filed by this promotion.
select matches(pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$
  select private.promote_close('16100000-0000-4000-8000-000000000001', 'task', 'd0000000-0000-4000-8000-000000000002') $q$),
  '^42501: promote: only a record filed by this promotion is linked', 'promote_close refuses an existing task');

-- ---- Promote to a decision -------------------------------------------------------------------------
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000008', '16100000-0000-4000-8000-000000000002', 'decision',
                          ', p_decider_id => ''a0000000-0000-4000-8000-000000000009''::uuid'),
  '42501', 'the decider is the Founder or the Business Head');
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000008', '16100000-0000-4000-8000-000000000002', 'decision'),
  'decision Decision true', 'the AM raises a decision from the decision remark');
select is(
  (select d.status::text || ' ' || (d.owner_id = 'a0000000-0000-4000-8000-000000000008')::text
          || ' ' || (d.decider_id = 'a0000000-0000-4000-8000-000000000002')::text
          || ' ' || (d.brand_id = 'b0000000-0000-4000-8000-000000000001')::text
          || ' ' || (d.decided_at is null)::text || ' ' || (d.decision is null)::text
          || ' ' || (d.context like 'Raise the Demo Foods retainer from April?%?thread=16000000-0000-4000-8000-000000000002')::text
   from public.decisions d where d.title = 'Raise the Demo Foods retainer from April?'),
  'open true true true true true true',
  'the decision: open, raised by the AM, decided by the Business Head (default), brand copied, not decided, context links back to the remark');
select is(pg_temp.promote('a0000000-0000-4000-8000-000000000002', '16100000-0000-4000-8000-000000000002', 'decision'),
  'decision Decision false', 'idempotent for decisions too');
select is(
  (select count(*)::int from public.thread_messages
   where thread_id = '16000000-0000-4000-8000-000000000002' and kind = 'system' and system_event = 'promoted_decision'),
  1, 'one promoted_decision line');
select is(pg_temp.val('a0000000-0000-4000-8000-000000000008', $q$
  select count(*)::text from public.decisions where title = 'Raise the Demo Foods retainer from April?' $q$),
  '1', 'the AM reads the decision raised');

-- ---- Grants and shape ------------------------------------------------------------------------------
select is(
  (select has_function_privilege('anon', 'public.promote_thread(uuid, text, text, uuid, timestamptz, uuid, public.priority, uuid, date)', 'EXECUTE')::text
          || ' ' || has_function_privilege('authenticated', 'public.promote_thread(uuid, text, text, uuid, timestamptz, uuid, public.priority, uuid, date)', 'EXECUTE')::text
          || ' ' || has_function_privilege('anon', 'private.promote_open(uuid, text, uuid)', 'EXECUTE')::text
          || ' ' || has_function_privilege('anon', 'private.promote_close(uuid, text, uuid)', 'EXECUTE')::text
          || ' ' || has_function_privilege('authenticated', 'private.work_blockers_stamp()', 'EXECUTE')::text),
  'false true false false false', 'grants: signed-in callers run promote_thread; anon nothing');
select is(
  (select string_agg(p.proname || ':' || p.prosecdef::text || ':' || coalesce(array_to_string(p.proconfig, ','), ''), ' ' order by p.proname)
   from pg_proc p
   where p.oid in ('public.promote_thread(uuid, text, text, uuid, timestamptz, uuid, public.priority, uuid, date)'::regprocedure,
                   'private.promote_open(uuid, text, uuid)'::regprocedure, 'private.promote_close(uuid, text, uuid)'::regprocedure)),
  'promote_close:true:search_path=public, pg_temp promote_open:true:search_path=public, pg_temp promote_thread:false:search_path=public, pg_temp',
  'promote_thread is security invoker (the record is filed as the caller); its two steps are definer with search_path pinned');

-- ---- Blockers: resolved_at ------------------------------------------------------------------------
-- (Each write is its own statement: a check in the same statement would read the snapshot before it.)
select is(pg_temp.act('a0000000-0000-4000-8000-000000000010', $q$
  insert into public.blockers (id, task_id, brand_id, raised_by, impact, needed_from_id, required_by, resolved_at)
  values ('16200000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
          public.current_person_id(), 'The March posts wait for the logo', 'a0000000-0000-4000-8000-000000000008',
          current_date + 2, now() - interval '3 days') $q$),
  'ok', 'the employee raises a blocker on their task');
select is((select resolved_at from public.blockers where id = '16200000-0000-4000-8000-000000000001'),
  null, 'a resolved_at typed on an open blocker is not kept');
select is(pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$
  update public.blockers set status = 'resolved' where id = '16200000-0000-4000-8000-000000000001' $q$),
  'ok', 'the Team Lead resolves it');
select is((select resolved_at = now() from public.blockers where id = '16200000-0000-4000-8000-000000000001'),
  true, 'resolved_at is the time of the move');
select is(pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$
  update public.blockers set resolved_at = now() - interval '9 days', next_action = 'none'
  where id = '16200000-0000-4000-8000-000000000001' $q$),
  'ok', 'an edit that types resolved_at goes through');
select is((select resolved_at = now() from public.blockers where id = '16200000-0000-4000-8000-000000000001'),
  true, 'the typed resolved_at is put back');
select is(pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$
  update public.blockers set status = 'open' where id = '16200000-0000-4000-8000-000000000001' $q$),
  'ok', 'the Team Lead re-opens it');
select is((select resolved_at from public.blockers where id = '16200000-0000-4000-8000-000000000001'),
  null, 're-opened, it has no resolved_at');

-- ---- Handoffs: a decline says why (round 2, QA D4; docs/02 F9 step 2) -------------------------------
insert into public.handoffs (id, from_department_id, to_department_id, requested_by, due_on)
select '16300000-0000-4000-8000-000000000001', f.id, t.id, 'a0000000-0000-4000-8000-000000000009', current_date + 3
from public.departments f, public.departments t where f.code = 'social_media' and t.code = 'studio';
select is(pg_temp.act('a0000000-0000-4000-8000-000000000002', $q$
  update public.handoffs set status = 'declined' where id = '16300000-0000-4000-8000-000000000001' $q$),
  '23514: new row for relation "handoffs" violates check constraint "handoffs_decline_reason_given"',
  'a decline with no reason is refused');
select matches(pg_temp.act('a0000000-0000-4000-8000-000000000002', $q$
  update public.handoffs set status = 'declined', decline_reason = E' \r\n ' where id = '16300000-0000-4000-8000-000000000001' $q$),
  '^23514', 'nor with a blank one');
select is(pg_temp.act('a0000000-0000-4000-8000-000000000002', $q$
  update public.handoffs set status = 'declined', decline_reason = 'Studio is booked until April'
  where id = '16300000-0000-4000-8000-000000000001' $q$),
  'ok', 'the receiving side declines with a reason');
select matches(pg_temp.act('a0000000-0000-4000-8000-000000000002', $q$
  update public.handoffs set decline_reason = 'Something else' where id = '16300000-0000-4000-8000-000000000001' $q$),
  '^42501: handoffs: a reason is given only when', 'the reason is not rewritten later');
select matches(pg_temp.act('a0000000-0000-4000-8000-000000000009', $q$
  insert into public.handoffs (from_department_id, to_department_id, requested_by, due_on, decline_reason)
  select f.id, t.id, public.current_person_id(), current_date + 3, 'pre-declined'
  from public.departments f, public.departments t where f.code = 'social_media' and t.code = 'studio' $q$),
  '^42501', 'a request carries no reason');

select * from finish();
rollback;

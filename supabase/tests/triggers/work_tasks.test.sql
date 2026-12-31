-- P1-T14: tasks and projects (database part), migration 20261223170000_06_triggers_work.sql.
--   shape   the triggers, their order after guard_tasks, and who may execute what;
--   F8      the flow assign -> acknowledge -> start -> block -> resume -> submit -> changes requested ->
--           rework -> submit -> approve, with task_events and reviews at each step; first_pass false
--           after a change request and true on a first-round approval;
--   F1      required reasons: blocked (reason and who can unblock), cancelled, changes requested (note);
--   F2      acknowledged_at, started_at and submitted_at are the database's;
--   due_at  the assignee cannot move it; the Team Lead can, and the change is logged;
--   F4      reassign, then approve: someone who worked on the task as its assignee does not decide it;
--           someone who only held it before work started does;
--   history task_events and task reviews cannot be written by hand (only note events);
--   task_move gives the same answer for a hidden task and a missing one;
--   self    self-tasks: the DMH (no home department) files one in its unit; the Portal Admin cannot
--           (docs/04 §3 gives it no task access); the Employee can;
--   keys    KG-<n> from the sequence; a key a signed-in caller sends is replaced (round 2);
--   job     tasks.create_recurring: monthly, weekly and daily rules, working days through work.*, once
--           per item and due day, unsupported rules skipped, not callable by signed-in people.
--   round 2 H-1/M-1/D2 (no task filed past assigned, no typed times), D1/M-3 (keys), QA decision 2 (the
--           Founder, HR, Talent and Finance file no task), L-3 (decisions after submission), D4/D6
--           (reasons), M-2/D3 (note events), L-2 (who worked on it), L-4 (evidence link), projects.value,
--           D5/L-1 (the job).
--   round 2b D9 (a)/F8 (only the docs/04 §3 writers file tasks; the others work on their own), N-1 (no sent
--           id or template), N-2 (the submitter does not approve), N-4 (projects.value read and written by
--           the Founder, BH, Finance, Head of Sales and the brand's AM).
--   round 2c D13 (the Founder files, moves, edits and notes no task, nobody assigns one to the Founder or
--           names it reviewer, the job files none for it), D15 (a note needs the same right as a change).
-- Fixtures are fictional, inserted in this rolled-back transaction.
begin;
select plan(147);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.keep_as(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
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
  return res;
end $$;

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

-- The message of a refused statement (to check the plain words), or 'ok'.
create function pg_temp.msg_as(p uuid, q text) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    raise exception using errcode = 'XT003', message = 'ok';
  exception when others then
    res := sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

create function pg_temp.dept(c text) returns uuid language sql as $$ select id from public.departments where code = c $$;
create function pg_temp.t(n int) returns uuid language sql as $$ select ('14140000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.mv(n int, s text) returns text language sql as $$
  select format('select * from public.task_move(%L, %L)', pg_temp.t(n), s) $$;
create function pg_temp.ev(n int) returns text language sql as $$
  select coalesce(string_agg(e.kind || ':' || coalesce(e.from_value, '-') || '>' || coalesce(e.to_value, '-'), ' ' order by e.at), '')
  from public.task_events e where e.task_id = pg_temp.t(n) $$;

-- People: 2 BH, 3 DMH, 9 TL (social media lead), 10 Employee (social media), 13 Finance, 14 Portal Admin.
create temp table who (k text primary key, id uuid) on commit drop;
insert into who values ('bh', 'a0000000-0000-4000-8000-000000000002'), ('dmh', 'a0000000-0000-4000-8000-000000000003'),
  ('tl', 'a0000000-0000-4000-8000-000000000009'), ('emp', 'a0000000-0000-4000-8000-000000000010'),
  ('fin', 'a0000000-0000-4000-8000-000000000013'), ('admin', 'a0000000-0000-4000-8000-000000000014');
grant select on pg_temp.who to authenticated;
create function pg_temp.p(k text) returns uuid language sql as $$ select id from pg_temp.who where who.k = $1 $$;
-- Round 2b (security N-1): a signed-in insert never keeps the id it sends, so a fixture filed by a person is
-- moved to its fixed id afterwards, as the owner (no task event or review points at it yet).
create function pg_temp.rekey(n int, ttl text) returns void language sql as $$
  update public.tasks set id = pg_temp.t(n) where title = ttl and id <> pg_temp.t(n) $$;

-- ---- shape -----------------------------------------------------------------------------------------
select is(
  array(select tg.tgname::text from pg_trigger tg
        where tg.tgrelid = 'public.tasks'::regclass and not tg.tgisinternal
          and tg.tgtype & 2 = 2 order by tg.tgname),
  array['_stamp_actor', 'guard_tasks', 'sow_line_link', 'work_tasks_flow'],
  'shape: BEFORE ROW triggers on tasks fire _stamp_actor, guard_tasks, sow_line_link (P2-T04), then work_tasks_flow (name order)');
select ok(exists (select 1 from pg_trigger where tgrelid = 'public.tasks'::regclass and tgname = 'work_tasks_log'
                  and tgtype & 2 = 0 and tgtype & 16 = 16),
  'shape: work_tasks_log is an AFTER UPDATE trigger');
select is(
  array(select p.oid::regprocedure::text from pg_proc p
        where p.oid in ('private.work_tasks_flow()'::regprocedure, 'private.work_tasks_log()'::regprocedure,
                        'private.next_task_key()'::regprocedure, 'private.worked_on_task(uuid, uuid)'::regprocedure,
                        'tasks.create_recurring(date)'::regprocedure)
          and (has_function_privilege('authenticated', p.oid, 'execute')
               or has_function_privilege('anon', p.oid, 'execute'))),
  '{}'::text[], 'shape: the trigger functions, the key, the history check and the job are executable by nobody signed in');
select ok(has_function_privilege('authenticated', 'public.task_move(uuid, public.task_status, text, uuid, integer)', 'execute')
          and not has_function_privilege('anon', 'public.task_move(uuid, public.task_status, text, uuid, integer)', 'execute'),
  'shape: task_move is for signed-in people only');
select ok((select prosecdef from pg_proc where oid = 'public.task_move(uuid, public.task_status, text, uuid, integer)'::regprocedure) is false,
  'shape: task_move runs as the caller (RLS and the guards apply)');

-- ---- fixtures: the Team Lead assigns (F8 "assign") ---------------------------------------------------
select is(pg_temp.keep_as(pg_temp.p('tl'), format($q$
  insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at)
  select %L, '', 'Write the February captions (P1-T14)', d.id, d.unit_id, %L, %L, %L, now() + interval '3 days'
  from public.departments d where d.code = 'social_media' $q$, pg_temp.t(1), pg_temp.p('tl'), pg_temp.p('emp'), pg_temp.p('tl'))),
  '1', 'F8 assign: the Team Lead files a task for the Employee, with itself as reviewer');
select pg_temp.rekey(1, 'Write the February captions (P1-T14)');  -- round 2b N-1: the sent id is replaced; the fixture keeps t(1)
select ok((select key ~ '^KG-[0-9]+$' and substring(key from 4)::bigint >= 1001
                  and (select count(*) from public.tasks k where k.key = t.key) = 1 from public.tasks t where id = pg_temp.t(1)),
  'keys: a task sent with a blank key gets KG-<n> from the sequence (round 2), a key no other task has');
select is(pg_temp.keep_as(pg_temp.p('tl'), format($q$
  insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at)
  select %L, 'W14-K2', 'Approve-first-time task (P1-T14)', d.id, d.unit_id, %L, %L, %L, now() + interval '3 days'
  from public.departments d where d.code = 'social_media' $q$, pg_temp.t(2), pg_temp.p('tl'), pg_temp.p('emp'), pg_temp.p('tl'))),
  '1', 'fixture: a second task for the Employee, sent with its own key');
select pg_temp.rekey(2, 'Approve-first-time task (P1-T14)');  -- round 2b N-1: the sent id is replaced; the fixture keeps t(2)
select ok((select key ~ '^KG-[0-9]+$' from public.tasks where id = pg_temp.t(2)),
  'keys: a key a signed-in caller sends is replaced by the database''s (round 2, QA D1, security M-3; round 1 kept it)');
select is((select count(*)::int from public.task_events where task_id in (pg_temp.t(1), pg_temp.t(2))), 0,
  'history: filing a task writes no event (created_at and created_by are the creation)');

-- ---- F8 flow on task 1 -----------------------------------------------------------------------------
select is(pg_temp.keep_as(pg_temp.p('emp'), pg_temp.mv(1, 'acknowledged')), '1', 'F8: the Employee acknowledges');
select ok((select acknowledged_at = now() from public.tasks where id = pg_temp.t(1)), 'F2: acknowledged_at is the database''s time');
select is(pg_temp.keep_as(pg_temp.p('emp'), pg_temp.mv(1, 'in_progress')), '1', 'F8: the Employee starts');
select ok((select started_at = now() from public.tasks where id = pg_temp.t(1)), 'F2: started_at is the database''s time');
select is(pg_temp.run_as(pg_temp.p('emp'), pg_temp.mv(1, 'blocked')), '23514', 'F1: blocked needs a reason and who can unblock it');
select is(pg_temp.msg_as(pg_temp.p('emp'), pg_temp.mv(1, 'blocked')),
  'tasks: add a reason for blocking and the person who can unblock it (docs/02 F8)', 'F1: in plain words');
select is(pg_temp.run_as(pg_temp.p('emp'), format('select * from public.task_move(%L, %L, %L)', pg_temp.t(1), 'blocked', 'waiting for the brand brief')),
  '23514', 'F1: a reason without the person who can unblock it is not enough');
select is(pg_temp.run_as(pg_temp.p('emp'), format($q$ update public.tasks set status = 'blocked', blocked_reason = '  ', blocked_needed_from = %L where id = %L $q$,
  pg_temp.p('tl'), pg_temp.t(1))), '23514', 'F1: a blank reason is no reason (direct update)');
select is(pg_temp.keep_as(pg_temp.p('emp'), format('select * from public.task_move(%L, %L, %L, %L)', pg_temp.t(1), 'blocked',
  'waiting for the brand brief', pg_temp.p('tl'))), '1', 'F1: blocked with a reason and the Team Lead to unblock it');
select is((select blocked_reason || ' / ' || (blocked_needed_from = pg_temp.p('tl'))::text from public.tasks where id = pg_temp.t(1)),
  'waiting for the brand brief / true', 'F1: task_move writes the reason and who can unblock it');
select is((select note from public.task_events where task_id = pg_temp.t(1) and kind = 'status' and to_value = 'blocked'),
  'waiting for the brand brief', 'history: the blocked event carries the reason');
select is(pg_temp.keep_as(pg_temp.p('emp'), pg_temp.mv(1, 'in_progress')), '1', 'F8: the Employee resumes');
select is(pg_temp.run_as(pg_temp.p('emp'), format($q$ update public.tasks set submitted_at = now() - interval '2 days' where id = %L $q$, pg_temp.t(1))),
  '42501', 'F2: the Employee does not write submitted_at by hand');
select is(pg_temp.run_as(pg_temp.p('emp'), format($q$ update public.tasks set acknowledged_at = null where id = %L $q$, pg_temp.t(1))),
  '42501', 'F2: nor clear acknowledged_at');
select is(pg_temp.run_as(pg_temp.p('emp'), format($q$ update public.tasks set status = 'submitted', submitted_at = now() - interval '2 days' where id = %L $q$, pg_temp.t(1))),
  '42501', 'F2 (round 2, P1-T04b D-2): a submitted_at typed with the move is refused, not replaced (round 1 replaced it)');
select is(pg_temp.keep_as(pg_temp.p('emp'), format($q$ update public.tasks set status = 'submitted', deliverable_url = 'https://drive.example/p1t14-1' where id = %L $q$, pg_temp.t(1))),
  '1', 'F8: the Employee submits with the evidence link (a direct update works too; no time is sent)');
select ok((select submitted_at = now() from public.tasks where id = pg_temp.t(1)), 'F2: submitted_at is the database''s time');
select is(pg_temp.run_as(pg_temp.p('tl'), format($q$ update public.tasks set status = 'changes_requested' where id = %L $q$, pg_temp.t(1))),
  '23514', 'F1: changes requested needs a note (a direct update has none)');
select is(pg_temp.msg_as(pg_temp.p('tl'), pg_temp.mv(1, 'changes_requested')),
  'tasks: add a note saying what to change (docs/02 F8)', 'F1: in plain words');
select is(pg_temp.keep_as(pg_temp.p('tl'), format('select * from public.task_move(%L, %L, %L)', pg_temp.t(1), 'changes_requested',
  'Use the brand''s tone guide for the first two captions')), '1', 'F8: the Team Lead requests changes with a note');
select is((select string_agg(r.round || ' ' || r.decision || ' ' || (r.reviewer_id = pg_temp.p('tl'))::text || ' ' || r.note
                             || ' ' || (r.submitted_at is not null)::text, '; ')
           from public.reviews r where r.record_type = 'task' and r.record_id = pg_temp.t(1)),
  '1 changes_requested true Use the brand''s tone guide for the first two captions true',
  'reviews: round 1, changes requested, by the Team Lead, with the note and the submission time');
select ok((select reviewed_at = now() and first_pass is null from public.tasks where id = pg_temp.t(1)),
  'F3: the first decision writes reviewed_at; first_pass is still open');
select is((select note from public.task_events where task_id = pg_temp.t(1) and kind = 'status' and to_value = 'changes_requested'),
  'Use the brand''s tone guide for the first two captions', 'history: the change request carries the note');
select is(pg_temp.keep_as(pg_temp.p('emp'), pg_temp.mv(1, 'in_progress')), '1', 'F8: the Employee reworks');
select is(pg_temp.keep_as(pg_temp.p('emp'), pg_temp.mv(1, 'submitted')), '1', 'F8: and resubmits');
select is(pg_temp.run_as(pg_temp.p('emp'), pg_temp.mv(1, 'approved')), '42501', 'F8: the Employee does not approve its own task');
select is(pg_temp.run_as(pg_temp.p('tl'), format('select * from public.task_move(%L, %L, null, null, 9)', pg_temp.t(1), 'approved')),
  '22023', 'task_move: a score is 1 to 5');
select is(pg_temp.keep_as(pg_temp.p('tl'), format('select * from public.task_move(%L, %L, %L, null, 4)', pg_temp.t(1), 'approved', 'Good now')),
  '1', 'F8: the Team Lead approves, with a score');
select is((select first_pass::text || ' ' || (approved_at = now())::text from public.tasks where id = pg_temp.t(1)),
  'false true', 'F3: approved after a change request: first_pass false; approved_at the database''s time');
select is((select string_agg(r.round || ' ' || r.decision || ' ' || coalesce(r.score::text, '-'), '; ' order by r.round)
           from public.reviews r where r.record_type = 'task' and r.record_id = pg_temp.t(1)),
  '1 changes_requested -; 2 approved 4', 'reviews: round 2, approved, score 4');
select is(pg_temp.ev(1),
  'status:assigned>acknowledged status:acknowledged>in_progress status:in_progress>blocked status:blocked>in_progress status:in_progress>submitted status:submitted>changes_requested status:changes_requested>in_progress status:in_progress>submitted status:submitted>approved',
  'history: every status move, in order');
select ok((select bool_and(e.actor_id = case when e.to_value in ('changes_requested', 'approved') then pg_temp.p('tl') else pg_temp.p('emp') end)
           from public.task_events e where e.task_id = pg_temp.t(1)),
  'history: each event names who made the move');

-- First-round approval on task 2.
select is(pg_temp.keep_as(pg_temp.p('emp'), pg_temp.mv(2, 'in_progress')) || ' ' ||
          pg_temp.keep_as(pg_temp.p('emp'), pg_temp.mv(2, 'submitted')) || ' ' ||
          pg_temp.keep_as(pg_temp.p('tl'), format($q$ update public.tasks set status = 'approved', approved_at = '2026-01-01 00:00+00', first_pass = false where id = %L $q$, pg_temp.t(2))),
  '1 1 1', 'F8: task 2 is started, submitted and approved (the approver sends its own approved_at and first_pass)');
select is((select first_pass::text from public.tasks where id = pg_temp.t(2)), 'true', 'F3: approved in round 1: first_pass true');
select is((select string_agg(r.round || ' ' || r.decision, '; ') from public.reviews r where r.record_type = 'task' and r.record_id = pg_temp.t(2)),
  '1 approved', 'reviews: round 1 approved');
select ok((select approved_at = now() from public.tasks where id = pg_temp.t(2)),
  'F3: approved_at is the database''s time, not the one sent');

-- ---- due_at ----------------------------------------------------------------------------------------
select is(pg_temp.keep_as(pg_temp.p('tl'), format($q$
  insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at)
  select %L, '', 'Due-date task (P1-T14)', d.id, d.unit_id, %L, %L, %L, now() + interval '3 days'
  from public.departments d where d.code = 'social_media' $q$, pg_temp.t(3), pg_temp.p('tl'), pg_temp.p('emp'), pg_temp.p('tl'))),
  '1', 'fixture: task 3');
select pg_temp.rekey(3, 'Due-date task (P1-T14)');  -- round 2b N-1: the sent id is replaced; the fixture keeps t(3)
select is(pg_temp.run_as(pg_temp.p('emp'), format($q$ update public.tasks set due_at = due_at + interval '2 days' where id = %L $q$, pg_temp.t(3))),
  '42501', 'due_at: the assignee cannot move the due date');
select is(pg_temp.keep_as(pg_temp.p('tl'), format($q$ update public.tasks set due_at = due_at + interval '1 day', priority = 'high' where id = %L $q$, pg_temp.t(3))),
  '1', 'due_at: the Team Lead moves it (and raises the priority)');
select is((select string_agg(e.kind, ' ' order by e.kind) from public.task_events e where e.task_id = pg_temp.t(3)),
  'due_at priority', 'history: the due date and priority changes are logged');

-- ---- cancelled -------------------------------------------------------------------------------------
select is(pg_temp.run_as(pg_temp.p('tl'), pg_temp.mv(3, 'cancelled')), '23514', 'F1: cancelling needs a reason');
select is(pg_temp.msg_as(pg_temp.p('tl'), pg_temp.mv(3, 'cancelled')), 'tasks: add a reason for cancelling (docs/02 F8)', 'F1: in plain words');
select is(pg_temp.keep_as(pg_temp.p('tl'), format('select * from public.task_move(%L, %L, %L)', pg_temp.t(3), 'cancelled', 'The client paused the campaign')),
  '1', 'F1: cancelled with a reason');
select is((select cancelled_reason from public.tasks where id = pg_temp.t(3)), 'The client paused the campaign', 'F1: task_move writes the reason');

-- ---- F4: reassign, then approve --------------------------------------------------------------------
-- The BH files task 4 for the Team Lead; the TL works it and submits; the BH hands it to the Employee;
-- the TL (now its department's writer, not its assignee) may not approve the work it did itself.
select is(pg_temp.keep_as(pg_temp.p('bh'), format($q$
  insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, due_at)
  select %L, '', 'TL''s own deliverable (P1-T14)', d.id, d.unit_id, %L, %L, now() + interval '3 days'
  from public.departments d where d.code = 'social_media' $q$, pg_temp.t(4), pg_temp.p('bh'), pg_temp.p('tl'))),
  '1', 'fixture: the BH files task 4 for the Team Lead');
select pg_temp.rekey(4, 'TL''s own deliverable (P1-T14)');  -- round 2b N-1: the sent id is replaced; the fixture keeps t(4)
select is(pg_temp.keep_as(pg_temp.p('tl'), pg_temp.mv(4, 'in_progress')) || ' ' || pg_temp.keep_as(pg_temp.p('tl'), pg_temp.mv(4, 'submitted')),
  '1 1', 'F4: the Team Lead works task 4 and submits it');
select is(pg_temp.keep_as(pg_temp.p('bh'), format($q$ update public.tasks set assignee_id = %L where id = %L $q$, pg_temp.p('emp'), pg_temp.t(4))),
  '1', 'F4: the BH hands task 4 to the Employee');
select is(pg_temp.run_as(pg_temp.p('tl'), pg_temp.mv(4, 'approved')), '42501', 'F4: the Team Lead, who did the work, cannot approve it now');
select is(pg_temp.msg_as(pg_temp.p('tl'), format('select * from public.task_move(%L, %L, %L)', pg_temp.t(4), 'changes_requested', 'x')),
  'tasks: someone who worked on the task as its assignee does not decide its review (docs/02 F8)', 'F4: nor request changes, in plain words');
select is(pg_temp.keep_as(pg_temp.p('bh'), pg_temp.mv(4, 'approved')), '1', 'F4 control: the BH, who never worked on it, approves');

-- Held only before work started: task 5 is the Team Lead's (as a recurring task would be), handed on
-- unstarted; the TL then reviews the Employee's work.
select is(pg_temp.keep_as(pg_temp.p('bh'), format($q$
  insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, due_at)
  select %L, '', 'Handed-on task (P1-T14)', d.id, d.unit_id, %L, %L, now() + interval '3 days'
  from public.departments d where d.code = 'social_media' $q$, pg_temp.t(5), pg_temp.p('bh'), pg_temp.p('tl'))),
  '1', 'fixture: task 5 for the Team Lead');
select pg_temp.rekey(5, 'Handed-on task (P1-T14)');  -- round 2b N-1: the sent id is replaced; the fixture keeps t(5)
select is(pg_temp.keep_as(pg_temp.p('bh'), format($q$ update public.tasks set assignee_id = %L, reviewer_id = %L where id = %L $q$,
  pg_temp.p('emp'), pg_temp.p('tl'), pg_temp.t(5))), '1', 'F4: task 5 is handed to the Employee before work starts, the TL reviews');
select is(pg_temp.keep_as(pg_temp.p('emp'), pg_temp.mv(5, 'in_progress')) || ' ' || pg_temp.keep_as(pg_temp.p('emp'), pg_temp.mv(5, 'submitted'))
          || ' ' || pg_temp.keep_as(pg_temp.p('tl'), pg_temp.mv(5, 'approved')),
  '1 1 1', 'F4 control: the Team Lead, who only held it unstarted, approves the Employee''s work');
select is((select string_agg(e.kind || ':' || (e.to_value = pg_temp.p('emp')::text)::text, ' ') from public.task_events e
           where e.task_id = pg_temp.t(5) and e.kind in ('assignee', 'reviewer')),
  'assignee:true reviewer:false', 'history: the hand-over and the reviewer are logged');

-- ---- history and reviews are written only by the triggers ------------------------------------------
select is(pg_temp.run_as(pg_temp.p('tl'), format($q$ insert into public.task_events (task_id, actor_id, kind, from_value, to_value)
  values (%L, %L, 'status', 'submitted', 'approved') $q$, pg_temp.t(1), pg_temp.p('tl'))),
  '42501', 'history: a status event cannot be written by hand');
select is(pg_temp.run_as(pg_temp.p('tl'), format($q$ insert into public.task_events (task_id, actor_id, kind, note)
  values (%L, %L, 'comment_link', 'See the shared folder: https://drive.example/p1t14-note') $q$, pg_temp.t(1), pg_temp.p('tl'))),
  '1', 'history: a note event in one''s own name is allowed (round 2: the link goes in the note, to_value stays empty)');
select is(pg_temp.run_as(pg_temp.p('tl'), format($q$ insert into public.reviews (record_type, record_id, round, reviewer_id, decision)
  values ('task', %L, 3, %L, 'approved') $q$, pg_temp.t(1), pg_temp.p('tl'))),
  '42501', 'reviews: a task review cannot be written by hand');
select is(pg_temp.run_as(pg_temp.p('tl'), format($q$ update public.reviews set score = 5 where record_type = 'task' and record_id = %L $q$, pg_temp.t(1))),
  '0', 'reviews: nor edited');

-- ---- task_move on a hidden or missing task ---------------------------------------------------------
select is(pg_temp.run_as(pg_temp.p('fin'), pg_temp.mv(1, 'closed')) || ' ' ||
          pg_temp.run_as(pg_temp.p('fin'), format('select * from public.task_move(%L, %L)', gen_random_uuid(), 'closed')),
  '42501 42501', 'task_move: a hidden task and a missing one give the same answer');

-- ---- self-tasks (BUILD_PLAN P1-T14: people with no home department) --------------------------------
select is(pg_temp.keep_as(pg_temp.p('dmh'), format($q$
  insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, due_at)
  select %L, '', 'DMH self-task (P1-T14)', d.id, d.unit_id, %L, %L, now() + interval '2 days'
  from public.departments d where d.code = 'social_media' $q$, pg_temp.t(6), pg_temp.p('dmh'), pg_temp.p('dmh'))),
  '1', 'self: the DMH (no home department) files a task for itself in a department of its unit');
select pg_temp.rekey(6, 'DMH self-task (P1-T14)');  -- round 2b N-1: the sent id is replaced; the fixture keeps t(6)
select is(pg_temp.run_as(pg_temp.p('admin'), format($q$
  insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at)
  select '', 'Admin self-task (P1-T14)', d.id, d.unit_id, %L, %L, now() + interval '2 days'
  from public.departments d where d.code = 'social_media' $q$, pg_temp.p('admin'), pg_temp.p('admin'))),
  '42501', 'self: the Portal Admin files no task (docs/04 §3: no task access)');
select is(pg_temp.run_as(pg_temp.p('emp'), format($q$
  insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at)
  select '', 'Employee self-task (P1-T14)', d.id, d.unit_id, %L, %L, now() + interval '2 days'
  from public.departments d where d.code = 'social_media' $q$, pg_temp.p('emp'), pg_temp.p('emp'))),
  '1', 'self: the Employee files a task for itself (docs/02 F8)');

-- ---- tasks.create_recurring ------------------------------------------------------------------------
-- 2027-03-01 is a Monday; the window is 1 to 8 March.
insert into public.task_templates (id, name, department_id, items, recurrence) values
  ('14150000-0000-4000-8000-000000000001', 'Monthly report (P1-T14)', pg_temp.dept('social_media'),
   '[{"title": "Monthly social report (P1-T14)", "effort": "m", "offset_days": 2, "reviewer_role": "team_lead"}]', 'FREQ=MONTHLY;BYMONTHDAY=5'),
  ('14150000-0000-4000-8000-000000000002', 'Weekly check (P1-T14)', pg_temp.dept('social_media'),
   '[{"title": "Weekly tracking check (P1-T14)", "offset_days": 0}, {"title": "Weekly comment sweep (P1-T14)", "effort": "xs"}]', 'FREQ=WEEKLY;BYDAY=MO'),
  ('14150000-0000-4000-8000-000000000003', 'Every other week (P1-T14)', pg_temp.dept('social_media'),
   '[{"title": "Unsupported rule (P1-T14)"}]', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO'),
  ('14150000-0000-4000-8000-000000000004', 'Daily (P1-T14)', pg_temp.dept('social_media'),
   '[{"title": "Daily inbox sweep (P1-T14)"}]', 'FREQ=DAILY');
insert into public.task_templates (id, name, department_id, items, recurrence, active) values
  ('14150000-0000-4000-8000-000000000005', 'Switched off (P1-T14)', pg_temp.dept('social_media'),
   '[{"title": "Off (P1-T14)"}]', 'FREQ=DAILY', false);

select is(tasks.create_recurring('2027-03-01'),
  1 + 2 * 2 + (select count(*)::int from generate_series('2027-03-01'::date, '2027-03-08'::date, interval '1 day') g
               where work.is_working_day(g::date, pg_temp.p('tl'))),
  'job: monthly 1, weekly 2 items x 2 Mondays, daily one per working day of the Team Lead; unsupported and inactive skipped');
select is(tasks.create_recurring('2027-03-01'), 0, 'job: a second run files nothing twice');
select is(tasks.create_recurring('2027-03-02'),
  case when work.is_working_day('2027-03-09', pg_temp.p('tl')) then 1 else 0 end,
  'job: the next day''s run files only the day that entered the window (9 March, daily), nothing twice');
select is((select count(*)::int from public.tasks where template_id = '14150000-0000-4000-8000-000000000003'), 0,
  'job: an unsupported RRULE (INTERVAL=2) files nothing');
select is((select (t.due_at = work.working_day_end(
                     case when work.is_working_day(work.add_working_days('2027-03-05', 2, pg_temp.p('tl')), pg_temp.p('tl'))
                          then work.add_working_days('2027-03-05', 2, pg_temp.p('tl'))
                          else work.add_working_days(work.add_working_days('2027-03-05', 2, pg_temp.p('tl')), 1, pg_temp.p('tl')) end))::text
                  || ' ' || t.effort || ' ' || t.status || ' ' || t.source || ' ' || (t.assignee_id = pg_temp.p('tl'))::text
                  || ' ' || (t.assigned_by = pg_temp.p('tl'))::text || ' ' || (t.source_ref = t.template_id)::text
                  || ' ' || (t.key ~ '^KG-[0-9]+$')::text || ' ' || (t.unit_id = d.unit_id)::text
           from public.tasks t join public.departments d on d.id = t.department_id
           where t.template_id = '14150000-0000-4000-8000-000000000001'),
  'true m assigned recurring true true true true true',
  'job: due 2 working days after the 5th (work.* helpers), effort from the item, assigned to the Team Lead, keyed');
select is(pg_temp.run_as(pg_temp.p('tl'), $q$ select tasks.create_recurring('2027-03-01') $q$), '42501',
  'job: a signed-in person cannot run it');

-- =====================================================================================================
-- Round 2 (QA D1 to D8, security H-1, M-1 to M-3, L-1 to L-4; coordinator decisions)
-- =====================================================================================================
create function pg_temp.pid(n int) returns uuid language sql as $$ select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
-- Run q as each seeded person 1..14 (1 Founder .. 14 Portal Admin); the answers joined by spaces.
create function pg_temp.each(q text) returns text language sql as $$
  select string_agg(pg_temp.keep_as(pg_temp.pid(n), q), ' ' order by n) from generate_series(1, 14) n $$;
-- A task filed by the owner (trusted code: a seed, an import), assigned to person asg, in status st.
create function pg_temp.own(n int, st text, asg uuid) returns void language sql as $$
  insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, due_at, status)
  select pg_temp.t(n), 'W14-R' || n, 'Round 2 task ' || n || ' (P1-T14)', d.id, d.unit_id, pg_temp.p('bh'), asg,
         now() + interval '3 days', st::public.task_status
  from public.departments d where d.code = 'social_media' $$;
create function pg_temp.self_ins(p uuid) returns text language sql as $$
  select pg_temp.keep_as(p, format($q$ insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at)
    select '', 'Self-task (P1-T14 round 2)', d.id, d.unit_id, %L, %L, now() + interval '2 days'
    from public.departments d where d.code = coalesce((select dd.code from public.departments dd join public.people pp on pp.department_id = dd.id where pp.id = %L), 'social_media') $q$, p, p, p)) $$;

-- ---- H-1, M-1, D2: no task is filed past assigned, and no step time is typed (P1-T04b guard) ---------
select is(pg_temp.run_as(pg_temp.p('tl'), format($q$
  insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at, status)
  select '', 'Filed submitted (P1-T14)', d.id, d.unit_id, %L, %L, now() + interval '1 day', 'submitted'
  from public.departments d where d.code = 'social_media' $q$, pg_temp.p('tl'), pg_temp.p('tl'))),
  '42501', 'H-1: the Team Lead files no task of its own already submitted (so none is handed on and self-approved)');
select is(pg_temp.keep_as(pg_temp.p('tl'), format($q$
  insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, due_at, acknowledged_at, started_at, submitted_at)
  select %L, '', 'Typed times (P1-T14)', d.id, d.unit_id, %L, %L, now() + interval '1 day', '2020-01-01', '2020-01-02', '2020-01-03'
  from public.departments d where d.code = 'social_media' $q$, pg_temp.t(20), pg_temp.p('tl'), pg_temp.p('emp'))),
  '1', 'M-1, D2: (fixture) the Team Lead files a task sending its own step times');
select pg_temp.rekey(20, 'Typed times (P1-T14)');  -- round 2b N-1: the sent id is replaced; the fixture keeps t(20)
select is((select concat_ws(',', acknowledged_at, started_at, submitted_at) from public.tasks where id = pg_temp.t(20)),
  '', 'M-1, D2: step times sent on insert are not kept');

-- ---- D1, M-3: keys come from the sequence --------------------------------------------------------------
select is(pg_temp.keep_as(pg_temp.p('emp'), format($q$
  insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, due_at)
  select %L, 'KG-999999999999999', 'Poisoned key (P1-T14)', d.id, d.unit_id, %L, %L, now() + interval '1 day'
  from public.departments d where d.code = 'social_media' $q$, pg_temp.t(21), pg_temp.p('emp'), pg_temp.p('emp'))),
  '1', 'D1: the QA scenario: an Employee files a self-task sending KG-999999999999999');
select pg_temp.rekey(21, 'Poisoned key (P1-T14)');  -- round 2b N-1: the sent id is replaced; the fixture keeps t(21)
select ok((select key <> 'KG-999999999999999' and key ~ '^KG-[0-9]{4,}$' from public.tasks where id = pg_temp.t(21)),
  'D1: the task is filed with the database''s key, not the one sent');
insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at)
select 'KG-999999999999999', 'Owner-filed long key (P1-T14)', d.id, d.unit_id, pg_temp.p('bh'), pg_temp.p('emp'), now() + interval '1 day'
from public.departments d where d.code = 'social_media';
select is(pg_temp.self_ins(pg_temp.p('emp')) || ' ' || pg_temp.self_ins(pg_temp.p('emp')) || ' ' || pg_temp.self_ins(pg_temp.p('tl')),
  '1 1 1', 'D1: even with KG-999999999999999 stored (trusted code keeps its key), the next tasks get keys');
select is((select count(distinct key)::int || '/' || count(*)::int from public.tasks where title = 'Self-task (P1-T14 round 2)'),
  '3/3', 'D1: each with its own key');
select is(pg_temp.run_as(pg_temp.p('tl'), format($q$ update public.tasks set key = 'KG-1' where id = %L $q$, pg_temp.t(1)))
          || ' ' || pg_temp.run_as(pg_temp.p('emp'), format($q$ update public.tasks set key = 'KG-2' where id = %L $q$, pg_temp.t(1))),
  '42501 42501', 'M-3: a key is never changed by hand, by the Team Lead or the assignee');
select ok(private.next_task_key() ~ '^KG-[0-9]+$' and not exists (select 1 from public.tasks where key = 'KG-' || currval('private.task_key_seq')),
  'D1: the next key is free (a key that exists is skipped)');

-- ---- QA decision 2, round 2b D9 (a): only the docs/04 §3 writers file tasks -----------------------------
select is(pg_temp.self_ins(pg_temp.pid(1)) || ' ' || pg_temp.self_ins(pg_temp.pid(5)) || ' ' || pg_temp.self_ins(pg_temp.pid(6))
          || ' ' || pg_temp.self_ins(pg_temp.pid(7)) || ' ' || pg_temp.self_ins(pg_temp.pid(11)) || ' ' || pg_temp.self_ins(pg_temp.pid(12))
          || ' ' || pg_temp.self_ins(pg_temp.pid(13)) || ' ' || pg_temp.self_ins(pg_temp.pid(14)),
  '1 1 42501 42501 42501 42501 42501 42501',
  'self: the Founder does since P2-T11 and the Head of Sales since Q-50; Sales exec, Sales Ops, HR, Talent, Finance and the Portal Admin file no task for themselves (docs/04 §3, round 2b)');
select is(pg_temp.msg_as(pg_temp.pid(11), format($q$ insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at)
    select '', 'x', d.id, d.unit_id, %L, %L, now() + interval '2 days' from public.departments d where d.code = 'hr' $q$, pg_temp.pid(11), pg_temp.pid(11))),
  'tasks: this role does not file tasks; the Founder, Business Head, DMH, Operations Head, Head of Sales, Account Managers, Team Leads and employees do (docs/04 §3)',
  'self: in plain words');

-- ---- L-3 / QA decision 1: decisions only after submission ----------------------------------------------
select pg_temp.own(22, 'in_progress', pg_temp.p('emp'));
select is(pg_temp.run_as(pg_temp.p('tl'), format('select * from public.task_move(%L, %L, null, null, 5)', pg_temp.t(22), 'approved'))
          || ' ' || pg_temp.run_as(pg_temp.p('tl'), format('select * from public.task_move(%L, %L, %L)', pg_temp.t(22), 'changes_requested', 'redo')),
  '42501 42501', 'L-3: no approval and no change request before the task is submitted');
select is(pg_temp.msg_as(pg_temp.p('bh'), format('select * from public.task_move(%L, %L)', pg_temp.t(22), 'approved')),
  'tasks: a task is approved or sent back for changes only after it is submitted (docs/02 F8)', 'L-3: in plain words (the BH too)');
select is(pg_temp.keep_as(pg_temp.p('emp'), pg_temp.mv(22, 'submitted')) || pg_temp.keep_as(pg_temp.p('tl'), pg_temp.mv(22, 'under_review'))
          || pg_temp.keep_as(pg_temp.p('tl'), format('select * from public.task_move(%L, %L, %L)', pg_temp.t(22), 'changes_requested', 'redo')),
  '111', 'L-3 control: submitted, under review, then changes requested');

-- ---- D4, D6: reasons trimmed, and kept while the task stays blocked or cancelled ----------------------
select pg_temp.own(23, 'in_progress', pg_temp.p('emp'));
select is(pg_temp.run_as(pg_temp.p('emp'), format('select * from public.task_move(%L, %L, %L, %L)', pg_temp.t(23), 'blocked', E'\n\t \r', pg_temp.p('tl')))
          || ' ' || pg_temp.run_as(pg_temp.p('tl'), format('select * from public.task_move(%L, %L, %L)', pg_temp.t(23), 'cancelled', E'\t\n')),
  '23514 23514', 'D4: a reason of tabs and newlines is no reason (blocked, cancelled)');
select is(pg_temp.run_as(pg_temp.p('emp'), format($q$ update public.tasks set status = 'blocked', blocked_reason = E'\n\t', blocked_needed_from = %L where id = %L $q$, pg_temp.p('tl'), pg_temp.t(23))),
  '23514', 'D4: nor by a direct update');
select is(pg_temp.keep_as(pg_temp.p('emp'), format('select * from public.task_move(%L, %L, %L, %L)', pg_temp.t(23), 'blocked', E'\n  Waiting for the logo\t ', pg_temp.p('tl'))),
  '1', 'D4: (fixture) blocked with a reason padded by newlines, spaces and tabs');
select is((select '[' || blocked_reason || ']' from public.tasks where id = pg_temp.t(23)), '[Waiting for the logo]',
  'D4: the reason is stored trimmed');
select is(pg_temp.run_as(pg_temp.p('emp'), format($q$ update public.tasks set blocked_reason = null where id = %L $q$, pg_temp.t(23)))
          || ' ' || pg_temp.run_as(pg_temp.p('emp'), format($q$ update public.tasks set blocked_reason = '   ' where id = %L $q$, pg_temp.t(23)))
          || ' ' || pg_temp.run_as(pg_temp.p('tl'), format($q$ update public.tasks set blocked_needed_from = null where id = %L $q$, pg_temp.t(23))),
  '23514 23514 23514', 'D6: blocked_reason and blocked_needed_from cannot be cleared while the task is blocked');
select is(pg_temp.keep_as(pg_temp.p('emp'), format($q$ update public.tasks set blocked_reason = 'Waiting for the final logo' where id = %L $q$, pg_temp.t(23))),
  '1', 'D6 control: the reason can be reworded while blocked');
select is(pg_temp.keep_as(pg_temp.p('tl'), format('select * from public.task_move(%L, %L, %L)', pg_temp.t(23), 'cancelled', 'Logo dropped'))
          || ' ' || pg_temp.run_as(pg_temp.p('tl'), format($q$ update public.tasks set cancelled_reason = E' \n' where id = %L $q$, pg_temp.t(23))),
  '1 23514', 'D6: the cancel reason cannot be cleared while the task is cancelled');

-- ---- M-2, D3: hand-written events are notes, dated now, with no values ---------------------------------
select is(pg_temp.run_as(pg_temp.p('emp'), format($q$ insert into public.task_events (task_id, actor_id, kind, from_value, to_value) values (%L, %L, 'Status', 'submitted', 'approved') $q$, pg_temp.t(22), pg_temp.p('emp')))
          || ' ' || pg_temp.run_as(pg_temp.p('emp'), format($q$ insert into public.task_events (task_id, actor_id, kind, note) values (%L, %L, 'note ', 'x') $q$, pg_temp.t(22), pg_temp.p('emp')))
          || ' ' || pg_temp.run_as(pg_temp.p('emp'), format($q$ insert into public.task_events (task_id, actor_id, kind, note) values (%L, %L, 'NOTE', 'x') $q$, pg_temp.t(22), pg_temp.p('emp'))),
  '42501 42501 42501', 'D3: look-alike kinds are refused (exact comparison)');
select is(pg_temp.run_as(pg_temp.p('emp'), format($q$ insert into public.task_events (task_id, actor_id, kind, to_value) values (%L, %L, 'comment_link', 'blocked') $q$, pg_temp.t(22), pg_temp.p('emp')))
          || ' ' || pg_temp.run_as(pg_temp.p('emp'), format($q$ insert into public.task_events (task_id, actor_id, kind, from_value, note) values (%L, %L, 'note', 'blocked', 'x') $q$, pg_temp.t(22), pg_temp.p('emp'))),
  '42501 42501', 'D3: a note carries no from_value or to_value');
select is(pg_temp.run_as(pg_temp.p('emp'), format($q$ insert into public.task_events (task_id, actor_id, kind, at, note) values (%L, %L, 'note', now() - interval '6 minutes', 'x') $q$, pg_temp.t(22), pg_temp.p('emp')))
          || ' ' || pg_temp.run_as(pg_temp.p('emp'), format($q$ insert into public.task_events (task_id, actor_id, kind, at, note) values (%L, %L, 'note', now() + interval '30 days', 'x') $q$, pg_temp.t(22), pg_temp.p('emp')))
          || ' ' || pg_temp.run_as(pg_temp.p('emp'), format($q$ insert into public.task_events (task_id, actor_id, kind, at, note) values (%L, %L, 'note', now() - interval '1 minute', 'Checked with the brand') $q$, pg_temp.t(22), pg_temp.p('emp'))),
  '42501 42501 1', 'D3: a note is dated now (within 5 minutes), never backdated or ahead');
select pg_temp.own(24, 'in_progress', pg_temp.p('emp'));
select is(pg_temp.keep_as(pg_temp.p('emp'), format('select * from public.task_move(%L, %L, %L, %L)', pg_temp.t(24), 'blocked', 'brief', pg_temp.p('tl'))),
  '1', 'D3: (fixture) task 24 is blocked');
select is((select count(*)::int from alerts.rule_task_blocked(now() + interval '4 days') h where h.record_id = pg_temp.t(24)), 1,
  'D3: task_blocked hits it four days on');
-- A look-alike row as only trusted code could now write it: to_value 'blocked', dated a month ahead.
insert into public.task_events (task_id, actor_id, kind, to_value, at)
values (pg_temp.t(24), pg_temp.p('emp'), 'comment_link', 'blocked', now() + interval '30 days');
select is((select count(*)::int from alerts.rule_task_blocked(now() + interval '4 days') h where h.record_id = pg_temp.t(24)), 1,
  'D3: task_blocked reads only status events (06b, kind = status): a note with to_value blocked does not move "blocked since"');

-- ---- L-2 / QA decision 3: who counts as having worked on the task --------------------------------------
-- A task with no work-step event (filed submitted by trusted code, as the seed and imports do), held by
-- the Team Lead, then handed to the Employee: the TL counts as having worked on it.
select pg_temp.own(25, 'submitted', pg_temp.p('tl'));
select is(pg_temp.keep_as(pg_temp.p('bh'), format($q$ update public.tasks set assignee_id = %L where id = %L $q$, pg_temp.p('emp'), pg_temp.t(25)))
          || ' ' || pg_temp.run_as(pg_temp.p('tl'), pg_temp.mv(25, 'approved'))
          || ' ' || pg_temp.keep_as(pg_temp.p('dmh'), pg_temp.mv(25, 'approved')),
  '1 42501 1', 'L-2: with no work-step event, an earlier assignee (the TL) does not decide; the DMH does');
-- The evidence link: the Team Lead sets the Employee's deliverable_url, so it does not review the work.
select pg_temp.own(26, 'in_progress', pg_temp.p('emp'));
select is(pg_temp.keep_as(pg_temp.p('tl'), format($q$ update public.tasks set deliverable_url = 'https://drive.example/p1t14-tl' where id = %L $q$, pg_temp.t(26)))
          || ' ' || pg_temp.keep_as(pg_temp.p('emp'), pg_temp.mv(26, 'submitted'))
          || ' ' || pg_temp.run_as(pg_temp.p('tl'), pg_temp.mv(26, 'approved'))
          || ' ' || pg_temp.keep_as(pg_temp.p('bh'), pg_temp.mv(26, 'approved')),
  '1 1 42501 1', 'L-2: a person who changed the evidence link counts as having worked on the task; the BH decides');
select ok(private.worked_on_task(pg_temp.t(26), pg_temp.p('tl')) and not private.worked_on_task(pg_temp.t(26), pg_temp.p('bh'))
          and not private.worked_on_task(pg_temp.t(5), pg_temp.p('tl')),
  'L-2: worked_on_task: the TL on task 26 yes, the BH no; the TL who only held task 5 unstarted no (accepted, QA decision 3)');

-- ---- L-4: the evidence link is a web address -------------------------------------------------------
select is(pg_temp.run_as(pg_temp.p('emp'), format($q$ update public.tasks set deliverable_url = 'javascript:alert(1)' where id = %L $q$, pg_temp.t(24)))
          || ' ' || pg_temp.run_as(pg_temp.p('emp'), format($q$ update public.tasks set deliverable_url = 'data:text/html,x' where id = %L $q$, pg_temp.t(24)))
          || ' ' || pg_temp.run_as(pg_temp.p('emp'), format($q$ update public.tasks set deliverable_url = 'HTTP://drive.example/x' where id = %L $q$, pg_temp.t(24))),
  '23514 23514 1', 'L-4: deliverable_url must start with http:// or https:// (javascript: and data: refused)');
select ok(exists (select 1 from pg_constraint where conrelid = 'public.tasks'::regclass and conname = 'tasks_deliverable_url_http' and contype = 'c'),
  'L-4: the check constraint exists (it binds trusted code too)');

-- ---- projects.value: the Founder, BH, Finance, Head of Sales and the brand's AM (round 2b, docs/04 §6) ----
insert into public.projects (id, code, unit_id, department_id, name, kind, owner_id, value)
select '14160000-0000-4000-8000-000000000001', 'W14-PRJ', d.unit_id, d.id, 'Value probe (P1-T14)', 'campaign', pg_temp.p('tl'), 12500000
from public.departments d where d.code = 'social_media';
insert into public.project_members (project_id, person_id) values
  ('14160000-0000-4000-8000-000000000001', pg_temp.p('emp')),
  ('14160000-0000-4000-8000-000000000001', pg_temp.pid(8)),
  ('14160000-0000-4000-8000-000000000001', pg_temp.pid(13));
select is(pg_temp.each($q$ select 1 from public.projects where code = 'W14-PRJ' $q$),
  '1 1 1 1 0 0 0 1 1 1 0 0 0 0', 'projects: who reads the probe project (internal, social media; the Employee, the AM and Finance are members; Finance has no project rows, docs/04 §3) (Q-35: the Operations Head too)');
select is(pg_temp.each($q$ select 1 from public.projects_public where code = 'W14-PRJ' and value = 12500000 $q$),
  '1 1 0 0 0 0 0 0 0 0 0 0 0 0', 'projects.value: of the readers of an internal project, the Founder and the BH read the value (projects_public); the DMH, the TL, the AM and the Employee do not (round 2b)');
select is(pg_temp.each($q$ select value from public.projects where code = 'W14-PRJ' $q$),
  '42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'projects.value: nobody reads it from the table itself');
select is(pg_temp.each($q$ select 1 from public.projects_public where code = 'W14-PRJ' and value is null $q$),
  '0 0 1 1 0 0 0 1 1 1 0 0 0 0', 'projects.value: the other readers get the row with value empty (Q-35: the Operations Head too)');

-- ---- D5, L-1: the recurring job ------------------------------------------------------------------------
update public.tasks set title = title || ' (renamed)', due_at = due_at + interval '1 day'
where template_id = '14150000-0000-4000-8000-000000000002';
select is(tasks.create_recurring('2027-03-01') || ' ' || tasks.create_recurring('2027-03-02'), '0 0',
  'D5: renaming a filed task (or moving its due date) does not make the job file it again: once per template, period and item');
select ok((select bool_and(t.id = md5('tasks.create_recurring:' || t.template_id || ':' || '2027-03-01' || ':1')::uuid)
           from public.tasks t where t.template_id = '14150000-0000-4000-8000-000000000004'
             and (t.due_at at time zone 'Asia/Kolkata')::date = '2027-03-01'),
  'D5: the task id is derived from the template, the period and the item');
create function public.p1t14_fail_probe() returns trigger language plpgsql as $$
begin
  if new.title = 'Fail me (P1-T14)' then raise exception 'probe failure'; end if;
  return new;
end $$;
create trigger p1t14_fail_probe before insert on public.tasks for each row execute function public.p1t14_fail_probe();
insert into public.task_templates (id, name, department_id, items, recurrence) values
  ('14150000-0000-4000-8000-000000000006', 'Sixty items (P1-T14)', pg_temp.dept('social_media'),
   (select jsonb_agg(jsonb_build_object('title', 'Item ' || g || ' (P1-T14)')) from generate_series(1, 60) g), 'FREQ=MONTHLY;BYMONTHDAY=3'),
  ('14150000-0000-4000-8000-000000000007', 'Failing (P1-T14)', pg_temp.dept('social_media'),
   '[{"title": "Fine first (P1-T14)"}, {"title": "Fail me (P1-T14)"}]', 'FREQ=MONTHLY;BYMONTHDAY=3');
select is(tasks.create_recurring('2027-03-02'), 50,
  'L-1: a template of 60 items files its first 50; a template that fails is undone alone and the job goes on');
select is((select count(*)::int from public.tasks where template_id = '14150000-0000-4000-8000-000000000007'), 0,
  'L-1: nothing of the failing template is kept (its first item included)');
-- (the probe trigger goes with the rollback)

-- =====================================================================================================
-- Round 2b (QA D9, security N-1, N-2, N-4; coordinator decisions)
-- =====================================================================================================
-- ---- D9 (a), F8: the roles that file no task work on their own ----------------------------------------
select pg_temp.own(30, 'assigned', pg_temp.pid(11));
select pg_temp.own(31, 'assigned', pg_temp.pid(6));
select is(pg_temp.keep_as(pg_temp.pid(11), pg_temp.mv(30, 'acknowledged')) || ' ' || pg_temp.keep_as(pg_temp.pid(11), pg_temp.mv(30, 'in_progress'))
          || ' ' || pg_temp.keep_as(pg_temp.pid(6), pg_temp.mv(31, 'acknowledged')),
  '1 1 1', 'D9: HR and the Sales exec make the assignee''s moves on the tasks assigned to them');
select is(pg_temp.each(format($q$ select 1 from public.tasks where id = %L $q$, pg_temp.t(30))),
  '1 1 1 1 0 0 0 0 1 0 1 0 0 0', 'D9: HR reads the task assigned to it (with the Founder, the BH, the DMH and the social media TL, who read the department''s tasks) (Q-35: the Operations Head too)');
-- Filed earlier (trusted code) by HR for Talent, with HR as reviewer, as the seed's KG-1033: can_edit_task
-- lets HR change it, and F8 refuses.
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at)
select pg_temp.t(32), 'W14-R32', 'Filed by HR for Talent (P1-T14)', d.id, d.unit_id, pg_temp.pid(11), pg_temp.pid(12), pg_temp.pid(11),
       now() + interval '3 days'
from public.departments d where d.code = 'hr';
select is(pg_temp.run_as(pg_temp.pid(11), format($q$ update public.tasks set title = 'Changed by HR' where id = %L $q$, pg_temp.t(32)))
          || ' ' || pg_temp.run_as(pg_temp.pid(11), format('select * from public.task_move(%L, %L, %L)', pg_temp.t(32), 'cancelled', 'Not needed')),
  '42501 42501', 'F8: HR changes no task that is not assigned to it (a task it filed earlier for Talent included)');
select is(pg_temp.msg_as(pg_temp.pid(11), format($q$ update public.tasks set title = 'Changed by HR' where id = %L $q$, pg_temp.t(32))),
  'tasks: whoever checks this work approves it or asks for changes once it is submitted, and changes nothing else on it (docs/04 §3)', 'F8: in plain words (Q-48: HR checks Talent, and does no more than that)');

-- ---- N-1: a signed-in insert keeps neither its id nor its template ------------------------------------
select is(pg_temp.keep_as(pg_temp.p('tl'), format($q$
  insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, due_at, template_id)
  select %L, '', 'N-1 probe (P1-T14)', d.id, d.unit_id, %L, %L, now() + interval '2 days', '14150000-0000-4000-8000-000000000002'
  from public.departments d where d.code = 'social_media' $q$, pg_temp.t(40), pg_temp.p('tl'), pg_temp.p('emp'))),
  '1', 'N-1: (fixture) the Team Lead files a task sending an id and a template');
select is((select (id <> pg_temp.t(40))::text || ' ' || coalesce(template_id::text, 'null') from public.tasks where title = 'N-1 probe (P1-T14)'),
  'true null', 'N-1: the id is the database''s and the template is empty, so no recurring occurrence can be squatted');

-- ---- N-2: the person who submitted the task does not approve it --------------------------------------
select pg_temp.own(33, 'in_progress', pg_temp.p('emp'));
select is(pg_temp.keep_as(pg_temp.p('tl'), pg_temp.mv(33, 'submitted')), '1',
  'N-2: (fixture) the Team Lead submits on the assignee''s behalf');
select is(pg_temp.run_as(pg_temp.p('tl'), format('select * from public.task_move(%L, %L, null, null, 5)', pg_temp.t(33), 'approved')),
  '42501', 'N-2: and may not approve it then');
select is(pg_temp.msg_as(pg_temp.p('tl'), format('select * from public.task_move(%L, %L)', pg_temp.t(33), 'approved')),
  'tasks: the person who submitted the task does not approve it (docs/02 F8)', 'N-2: in plain words');
select is(pg_temp.keep_as(pg_temp.p('bh'), format('select * from public.task_move(%L, %L)', pg_temp.t(33), 'approved')), '1',
  'N-2 control: someone else (the BH) approves it');

-- ---- N-4 and docs/04 §6: who reads and writes projects.value -------------------------------------------
-- W14-PRJ2 is on Demo Foods (b...001, its AM is the seeded AM, person 8); W14-PRJ3 is on a fixture brand
-- whose AM is a second (fixture) Account Manager, and the seeded AM is a member of it (it reads the row,
-- not the value).
insert into public.people (id, work_email, full_name, role, unit_id, employment_status)
select '14180000-0000-4000-8000-000000000001', 'w14.am2@kigantoglobal.test', 'W14 Second AM', 'account_manager', unit_id, 'active'
from public.people where id = pg_temp.pid(8);
insert into public.brands (id, slug, name, account_manager_id)
values ('14170000-0000-4000-8000-000000000001', 'w14-other-am', 'W14 brand of another AM (P1-T14)', '14180000-0000-4000-8000-000000000001');
insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id, value)
select v.id, v.code, v.brand, d.unit_id, d.id, v.name, 'campaign', pg_temp.p('tl'), v.value
from public.departments d,
     (values ('14160000-0000-4000-8000-000000000002'::uuid, 'W14-PRJ2', 'b0000000-0000-4000-8000-000000000001'::uuid, 'AM brand probe (P1-T14)', 9900000::bigint),
             ('14160000-0000-4000-8000-000000000003'::uuid, 'W14-PRJ3', '14170000-0000-4000-8000-000000000001'::uuid, 'Other brand probe (P1-T14)', 777::bigint)) v(id, code, brand, name, value)
where d.code = 'social_media';
insert into public.project_members (project_id, person_id) values
  ('14160000-0000-4000-8000-000000000003', pg_temp.pid(8));
select is(pg_temp.each($q$ select 1 from public.projects_public where code = 'W14-PRJ2' and value = 9900000 $q$),
  '1 1 0 0 0 0 0 1 0 0 0 0 0 0', 'docs/04 §6: on a brand project, the Founder, the BH and the brand''s AM read the value');
select is(pg_temp.each($q$ select 1 from public.projects_public where code = 'W14-PRJ3' and value is null $q$),
  '0 0 1 1 0 0 0 1 1 0 0 0 0 0', 'docs/04 §6: an AM who is not the brand''s AM reads the project without its value (Q-35: the Operations Head too)');
select is(pg_temp.run_as(pg_temp.p('tl'), $q$ update public.projects set value = 1 where code = 'W14-PRJ' $q$)
          || ' ' || pg_temp.run_as(pg_temp.p('bh'), $q$ update public.projects set value = 1 where code = 'W14-PRJ' $q$)
          || ' ' || pg_temp.run_as(pg_temp.pid(8), $q$ update public.projects set value = 1 where code = 'W14-PRJ2' $q$)
          || ' ' || pg_temp.run_as(pg_temp.pid(8), $q$ update public.projects set value = 1 where code = 'W14-PRJ3' $q$),
  '42501 1 1 0', 'N-4: the TL (its owner) does not write the value; the BH does; the AM writes its brand''s project (the other brand''s project it may not update at all: 0 rows)');
select is(pg_temp.run_as(pg_temp.p('tl'), $q$ update public.projects set name = 'Renamed (P1-T14)' where code = 'W14-PRJ' $q$), '1',
  'N-4 control: the TL still edits the project''s other columns');
select is(pg_temp.msg_as(pg_temp.p('tl'), $q$ update public.projects set value = 1 where code = 'W14-PRJ' $q$),
  'projects: the value is set by the Founder, Business Head, Finance, Head of Sales or the brand''s Account Manager (docs/04 §6)', 'N-4: in plain words');
select is(pg_temp.run_as(pg_temp.p('tl'), format($q$ insert into public.projects (code, unit_id, department_id, name, kind, owner_id, value)
    select 'W14-PRJ4', d.unit_id, d.id, 'TL with value (P1-T14)', 'campaign', %L, 5 from public.departments d where d.code = 'social_media' $q$, pg_temp.p('tl')))
          || ' ' || pg_temp.run_as(pg_temp.p('tl'), format($q$ insert into public.projects (code, unit_id, department_id, name, kind, owner_id)
    select 'W14-PRJ4', d.unit_id, d.id, 'TL without value (P1-T14)', 'campaign', %L from public.departments d where d.code = 'social_media' $q$, pg_temp.p('tl'))),
  '42501 1', 'N-4: a TL files a project without a value, never with one');

-- =====================================================================================================
-- Round 2c (QA D13, D15; coordinator decisions): the Founder read tasks only; notes follow changes.
-- P2-T11 (user decision 2026-12-25) turned D13 round: the Founder works on tasks as the Business Head does.
-- =====================================================================================================
-- t(50) was filed by the Founder for the BH with the Founder as reviewer (as the seed's KG-1038), t(51)
-- assigned to the Founder, and t(52) filed by the BH for the DMH, all by trusted code (the owner), as a
-- seed or an import would. RLS (can_edit_task) lets an assignee or a reviewer update a task, not the
-- person in assigned_by alone, so the Founder reaches t(50) and t(51) and F8 is what refuses it.
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at, status)
select v.id, v.k, v.ttl, d.id, d.unit_id, v.by, v.asg, v.rev, now() + interval '3 days', 'assigned'
from public.departments d,
     (values (pg_temp.t(50), 'W14-C50', 'Filed by the Founder (P1-T14 round 2c)', pg_temp.pid(1), pg_temp.pid(2), pg_temp.pid(1)),
             (pg_temp.t(51), 'W14-C51', 'Assigned to the Founder (P1-T14 round 2c)', pg_temp.pid(2), pg_temp.pid(1), null::uuid),
             (pg_temp.t(52), 'W14-C52', 'Filed by the BH for the DMH (P1-T14 round 2c)', pg_temp.pid(2), pg_temp.pid(3), null::uuid)) v(id, k, ttl, by, asg, rev)
where d.code = 'social_media';

-- ---- D13: the seed assigns no task to the Founder ------------------------------------------------------
select is((select count(*)::text from public.tasks t join public.people p on p.id in (t.assignee_id, t.reviewer_id)
           where p.role = 'founder' and t.key ~ '^KG-10[0-9]{2}$')
          || ' ' || (select (assignee_id = pg_temp.pid(2))::text from public.tasks where key = 'KG-1039')
          || ' ' || (select (reviewer_id = pg_temp.pid(2) and assigned_by = pg_temp.pid(1))::text from public.tasks where key = 'KG-1038'),
  '0 true true', 'D13: no seed task is assigned to or reviewed by the Founder; KG-1039 is the BH''s, KG-1038 (filed by the Founder) is reviewed by the BH');
select is(pg_temp.run_as(pg_temp.pid(1), $q$ update public.tasks set title = title || ' (edited)' where key = 'KG-1038' $q$)
          || ' ' || pg_temp.run_as(pg_temp.pid(1), $q$ update public.tasks set title = title || ' (edited)' where key = 'KG-1039' $q$),
  '1 1', 'P2-T11: the Founder edits KG-1038 and KG-1039, which it only filed');

-- ---- P2-T11: the Founder changes any task, including its own ----------------------------------------------
select is(pg_temp.run_as(pg_temp.pid(1), pg_temp.mv(51, 'acknowledged'))
          || ' ' || pg_temp.run_as(pg_temp.pid(1), format($q$ update public.tasks set title = 'Founder edit' where id = %L $q$, pg_temp.t(51)))
          || ' ' || pg_temp.run_as(pg_temp.pid(1), format($q$ insert into public.task_events (task_id, actor_id, kind, note) values (%L, %L, 'note', 'x') $q$, pg_temp.t(51), pg_temp.pid(1))),
  '1 1 1', 'P2-T11: on a task assigned to it, the Founder moves, edits and notes it');
select is(pg_temp.run_as(pg_temp.pid(1), format('select * from public.task_move(%L, %L, %L)', pg_temp.t(50), 'cancelled', 'Not needed'))
          || ' ' || pg_temp.run_as(pg_temp.pid(1), format($q$ update public.tasks set due_at = due_at + interval '1 day' where id = %L $q$, pg_temp.t(50))),
  '1 1', 'P2-T11: on a task it filed and reviews, the Founder cancels and reschedules it');
select is(pg_temp.msg_as(pg_temp.pid(1), format($q$ update public.tasks set title = 'Founder edit' where id = %L $q$, pg_temp.t(51))),
  'ok', 'P2-T11: and nothing is said against it');

-- ---- P2-T11: a task may be the Founder's, or be reviewed by the Founder ---------------------------------------------------------
select is(pg_temp.run_as(pg_temp.p('bh'), format($q$
  insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at)
  select '', 'For the Founder (P1-T14 round 2c)', d.id, d.unit_id, %L, %L, now() + interval '2 days'
  from public.departments d where d.code = 'management' $q$, pg_temp.p('bh'), pg_temp.pid(1))),
  '1', 'P2-T11: the BH files a task for the Founder');
select is(pg_temp.msg_as(pg_temp.p('bh'), format($q$
  insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at)
  select '', 'For the Founder (P1-T14 round 2c)', d.id, d.unit_id, %L, %L, now() + interval '2 days'
  from public.departments d where d.code = 'management' $q$, pg_temp.p('bh'), pg_temp.pid(1))),
  'ok', 'P2-T11: with no message');
select is(pg_temp.run_as(pg_temp.p('bh'), format($q$ update public.tasks set assignee_id = %L where id = %L $q$, pg_temp.pid(1), pg_temp.t(52)))
          || ' ' || pg_temp.run_as(pg_temp.p('bh'), format($q$ update public.tasks set assignee_id = %L where id = %L $q$, pg_temp.p('tl'), pg_temp.t(52))),
  '1 1', 'P2-T11: the BH reassigns a task to the Founder, as to the Team Lead');
select is(pg_temp.run_as(pg_temp.p('bh'), format($q$
  insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at)
  select '', 'Reviewed by the Founder (P1-T14 round 2c)', d.id, d.unit_id, %L, %L, %L, now() + interval '2 days'
  from public.departments d where d.code = 'management' $q$, pg_temp.p('bh'), pg_temp.p('bh'), pg_temp.pid(1))),
  '1', 'P2-T11: the BH files a task with the Founder as reviewer');
select is(pg_temp.msg_as(pg_temp.p('bh'), format($q$ update public.tasks set reviewer_id = %L where id = %L $q$, pg_temp.pid(1), pg_temp.t(52))),
  'ok', 'P2-T11: and names the Founder reviewer by a change');
select is(pg_temp.run_as(pg_temp.p('bh'), format($q$ update public.tasks set reviewer_id = %L where id = %L $q$, pg_temp.pid(1), pg_temp.t(52)))
          || ' ' || pg_temp.run_as(pg_temp.p('bh'), format($q$ update public.tasks set reviewer_id = %L where id = %L $q$, pg_temp.p('bh'), pg_temp.t(52))),
  '1 1', 'P2-T11: the reviewer becomes the Founder, or the BH itself');

-- ---- D13, kept: the recurring job files nothing for a department the Founder leads ---------------------------
insert into public.task_templates (id, name, department_id, items, recurrence) values
  ('14150000-0000-4000-8000-000000000020', 'Founder-led daily (P1-T14 round 2c)', pg_temp.dept('management'),
   '[{"title": "Founder-led sweep (P1-T14 round 2c)"}]', 'FREQ=DAILY');
select tasks.create_recurring('2027-05-03');
select is((select count(*)::int from public.tasks where template_id = '14150000-0000-4000-8000-000000000020'), 0,
  'D13: tasks.create_recurring skips a template of a department the Founder leads');

-- ---- D15: whoever may not change the task adds no note to it -------------------------------------------
select is(pg_temp.run_as(pg_temp.pid(11), format($q$ insert into public.task_events (task_id, actor_id, kind, note) values (%L, %L, 'note', 'x') $q$, pg_temp.t(32), pg_temp.pid(11)))
          || ' ' || pg_temp.run_as(pg_temp.pid(12), format($q$ insert into public.task_events (task_id, actor_id, kind, note) values (%L, %L, 'note', 'x') $q$, pg_temp.t(32), pg_temp.pid(12)))
          || ' ' || pg_temp.run_as(pg_temp.p('bh'), format($q$ insert into public.task_events (task_id, actor_id, kind, note) values (%L, %L, 'note', 'x') $q$, pg_temp.t(52), pg_temp.p('bh'))),
  '42501 1 1', 'D15: HR adds no note to the task it filed for Talent; Talent (the assignee) and the BH (the assigner, a writer) do');

select * from finish();
rollback;

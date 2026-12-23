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
--   keys    KG-<next> when none is sent;
--   job     tasks.create_recurring: monthly, weekly and daily rules, working days through work.*, once
--           per item and due day, unsupported rules skipped, not callable by signed-in people.
-- Fixtures are fictional, inserted in this rolled-back transaction.
begin;
select plan(77);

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

-- ---- shape -----------------------------------------------------------------------------------------
select is(
  array(select tg.tgname::text from pg_trigger tg
        where tg.tgrelid = 'public.tasks'::regclass and not tg.tgisinternal
          and tg.tgtype & 2 = 2 order by tg.tgname),
  array['_stamp_actor', 'guard_tasks', 'work_tasks_flow'],
  'shape: BEFORE ROW triggers on tasks fire _stamp_actor, guard_tasks, then work_tasks_flow (name order)');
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
select ok((select key ~ '^KG-[0-9]+$' and substring(key from 4)::int > (select max(substring(k.key from 4)::int) from public.tasks k
           where k.key ~ '^KG-[0-9]+$' and k.id <> pg_temp.t(1)) from public.tasks where id = pg_temp.t(1)),
  'keys: a task sent with no key gets KG-<highest + 1>');
select is(pg_temp.keep_as(pg_temp.p('tl'), format($q$
  insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, due_at)
  select %L, 'W14-K2', 'Approve-first-time task (P1-T14)', d.id, d.unit_id, %L, %L, %L, now() + interval '3 days'
  from public.departments d where d.code = 'social_media' $q$, pg_temp.t(2), pg_temp.p('tl'), pg_temp.p('emp'), pg_temp.p('tl'))),
  '1', 'fixture: a second task for the Employee (a key that is sent is kept)');
select is((select key from public.tasks where id = pg_temp.t(2)), 'W14-K2', 'keys: a key that is sent is kept');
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
select is(pg_temp.keep_as(pg_temp.p('emp'), format($q$ update public.tasks set status = 'submitted', submitted_at = now() - interval '2 days', deliverable_url = 'https://drive.example/p1t14-1' where id = %L $q$, pg_temp.t(1))),
  '1', 'F8: the Employee submits with the evidence link (a direct update works too, a submitted_at sent with it included)');
select ok((select submitted_at = now() from public.tasks where id = pg_temp.t(1)), 'F2: submitted_at is the database''s time, not the one sent');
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
select is(pg_temp.run_as(pg_temp.p('tl'), format($q$ insert into public.task_events (task_id, actor_id, kind, to_value, note)
  values (%L, %L, 'comment_link', 'https://drive.example/p1t14-note', 'See the shared folder') $q$, pg_temp.t(1), pg_temp.p('tl'))),
  '1', 'history: a note event in one''s own name is allowed');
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

select * from finish();
rollback;

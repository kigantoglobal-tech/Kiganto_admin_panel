-- QA for P1-T14 (independent of the builder's work_tasks.test.sql): 20261223170000_06_triggers_work.sql.
--   roles    every status move per role on an Employee's brand task (docs/04 §3 "Tasks and projects");
--   reasons  blocked, cancelled, changes requested; on insert too;
--   times    acknowledged_at, started_at, submitted_at, reviewed_at, closed_at, approved_at, first_pass;
--   F4       the reviewer rule (worked as assignee, reassigned, named reviewer, held only unstarted);
--   history  task_events and task reviews only from status moves;
--   keys     KG- keys, sent keys, renames;
--   move     task_move edges;
--   alerts   P1-T13's task_overdue, task_blocked, task_review_waiting through these triggers and alerts.run;
--   job      tasks.create_recurring edge rules and idempotency.
-- Round 1 marked the tests that pinned D1 to D6 as TODO; P1-T14 round 2 fixed them and removed the
-- markers. Where round 2 changed a decided behaviour, the test says so ("decided behaviour changed").
-- Fixtures are fictional, rolled back.
begin;
select plan(77);
-- This file is about the rules, not about today's defaults: it brings its own times.
update public.settings s set value = v.value::jsonb from (values ('working_hours', '{"start": "09:30", "end": "18:30"}')) v(key, value) where s.key = v.key;

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.as_(p int, q text) returns text language plpgsql as $$
declare n bigint; res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', ('a0000000-0000-4000-8000-0000000000' || lpad(p::text, 2, '0')), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q; get diagnostics n = row_count; res := n::text;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.pid(p int) returns uuid language sql as $$ select ('a0000000-0000-4000-8000-0000000000' || lpad(p::text, 2, '0'))::uuid $$;
create function pg_temp.t(n int) returns uuid language sql as $$ select ('99140000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- P1-T14 round 2b (security N-1): a signed-in insert gets a new id; the owner moves the fixture to t(n).
create function pg_temp.rekey(n int, ttl text) returns text language sql as $$
  update public.tasks set id = pg_temp.t(n) where title = ttl and id <> pg_temp.t(n);
  select '' $$;
create function pg_temp.mk(n int, st text default 'assigned', asg int default 10, by_ int default 9) returns void language sql as $$
  insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, due_at, status, brand_id)
  select pg_temp.t(n), 'QA14-' || n, 'QA probe ' || n, d.id, d.unit_id, pg_temp.pid(by_), pg_temp.pid(asg),
         now() + interval '2 days', st::public.task_status, 'b0000000-0000-4000-8000-000000000001'
  from public.departments d where d.code = 'social_media' $$;
create function pg_temp.mv(n int, s text, note text default null, nf int default null, sc int default null) returns text language sql as $$
  select format('select * from public.task_move(%L, %L, %L, %L, %L)', pg_temp.t(n), s, note,
                case when nf is null then null else pg_temp.pid(nf) end, sc) $$;
create function pg_temp.ins(asg int, by_ int, k text, extra_cols text default '', extra_vals text default '', ttl text default 'QA insert') returns text language sql as $$
  select pg_temp.as_(by_, format($q$ insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at %s)
    select %L, %L, d.id, d.unit_id, %L, %L, now() + interval '1 day' %s from public.departments d where d.code = 'social_media' $q$,
    extra_cols, k, ttl, pg_temp.pid(by_), pg_temp.pid(asg), extra_vals)) $$;
create function pg_temp.job(d date) returns text language plpgsql as $$
begin
  return tasks.create_recurring(d)::text;
exception when others then return sqlstate;
end $$;
create function pg_temp.al(n int) returns text language sql as $$
  select coalesce(string_agg(rule_code || '=' || state, ',' order by rule_code), 'none') from public.alerts where record_id = pg_temp.t(n) $$;

-- ---- roles: every move per role (1 Founder .. 14 Portal Admin) --------------------------------------
create temp table rm (r int, ack text, appr text, canc text, chreq text, see text) on commit drop;
select pg_temp.mk(100 + r), pg_temp.mk(200 + r, 'submitted'), pg_temp.mk(300 + r), pg_temp.mk(400 + r, 'submitted')
from generate_series(1, 14) r;
insert into rm
select r, pg_temp.as_(r, pg_temp.mv(100 + r, 'acknowledged')),
       pg_temp.as_(r, pg_temp.mv(200 + r, 'approved', 'fine', null, 3)),
       pg_temp.as_(r, pg_temp.mv(300 + r, 'cancelled', 'no longer needed')),
       pg_temp.as_(r, pg_temp.mv(400 + r, 'changes_requested', 'redo it')),
       pg_temp.as_(r, format('select 1 from public.tasks where id = %L', pg_temp.t(100 + r)))
from generate_series(1, 14) r;
select is((select string_agg(r || ':' || ack, ' ' order by r) from rm),
  '1:1 2:1 3:1 4:1 5:42501 6:42501 7:42501 8:1 9:1 10:1 11:42501 12:42501 13:42501 14:42501',
  'roles: acknowledge: BH, DMH, the brand''s AM, the TL, the assignee and the Founder (P2-T11) and the OH (Q-35); Sales (out of scope), HR, Talent, Finance, Portal Admin refused');
select is((select string_agg(r || ':' || appr, ' ' order by r) from rm),
  '1:1 2:1 3:1 4:1 5:42501 6:42501 7:42501 8:1 9:1 10:42501 11:42501 12:42501 13:42501 14:42501',
  'roles: approve: BH, DMH, AM, TL; never the assignee; nobody without write access (P2-T11) (Q-35: the Operations Head too)');
select is((select string_agg(r || ':' || canc, ' ' order by r) from rm),
  '1:1 2:1 3:1 4:1 5:42501 6:42501 7:42501 8:1 9:1 10:42501 11:42501 12:42501 13:42501 14:42501',
  'roles: cancel: the approvers only (P2-T11) (Q-35: the Operations Head too)');
select is((select string_agg(r || ':' || chreq, ' ' order by r) from rm),
  '1:1 2:1 3:1 4:1 5:42501 6:42501 7:42501 8:1 9:1 10:42501 11:42501 12:42501 13:42501 14:42501',
  'roles: request changes: the approvers only (P2-T11) (Q-35: the Operations Head too)');
select is((select string_agg(r || ':' || see, ' ' order by r) from rm),
  '1:1 2:1 3:1 4:1 5:0 6:0 7:0 8:1 9:1 10:1 11:0 12:0 13:0 14:0',
  'roles: who sees the task at all (Founder reads, Portal Admin and HR/Talent/Finance see nothing) (Q-35: the Operations Head too)');

-- ---- reasons -----------------------------------------------------------------------------------------
select pg_temp.mk(1, 'in_progress');
select is(pg_temp.as_(10, pg_temp.mv(1, 'blocked', 'brief', null)), '23514', 'reasons: blocked with a reason but no unblocker is refused');
select is(pg_temp.as_(10, format($q$ update public.tasks set status = 'blocked', blocked_reason = 'x' where id = %L $q$, pg_temp.t(1))), '23514',
  'reasons: a direct update to blocked without the unblocker is refused');
select is(pg_temp.as_(10, pg_temp.mv(1, 'blocked', 'brief missing', 9)), '1', 'reasons: blocked with reason and unblocker');
select is((select note from public.task_events where task_id = pg_temp.t(1) and kind = 'status' and to_value = 'blocked'), 'brief missing',
  'reasons: the blocked event carries the reason');
-- P1-T14 round 2: D6 fixed (TODO removed).
select is(pg_temp.as_(10, format($q$ update public.tasks set blocked_reason = null where id = %L $q$, pg_temp.t(1))), '23514',
  'reasons: the reason cannot be cleared while the task stays blocked');
select pg_temp.mk(14, 'in_progress');
select is(pg_temp.as_(10, format($q$ update public.tasks set status = 'blocked', blocked_reason = 'Waiting for login', blocked_needed_from = %L where id = %L $q$, pg_temp.pid(9), pg_temp.t(14))), '1',
  'reasons: a direct update to blocked with both');
select is((select note from public.task_events where task_id = pg_temp.t(14) and kind = 'status'), 'Waiting for login',
  'reasons: the event of a direct update carries the reason too');
select pg_temp.mk(2, 'submitted');
select is(pg_temp.as_(9, pg_temp.mv(2, 'changes_requested', '   ')), '23514', 'reasons: a blank change note is refused');
select is(pg_temp.as_(9, pg_temp.mv(2, 'cancelled', '   ')), '23514', 'reasons: a blank cancel reason is refused');
-- P1-T14 round 2 (decided behaviour changed: security H-1, P1-T04b N-1): no signed-in task is filed past
-- assigned, so a task filed straight into blocked or cancelled is refused whatever its reason (was 23514).
select is(pg_temp.ins(10, 9, '', ', status', ', ''blocked'''), '42501', 'reasons: no task is filed straight into blocked (draft or assigned only)');
select is(pg_temp.ins(10, 9, '', ', status', ', ''cancelled'''), '42501', 'reasons: nor straight into cancelled');

-- ---- the database's times ----------------------------------------------------------------------------
select pg_temp.mk(3);
select is(pg_temp.as_(10, pg_temp.mv(3, 'acknowledged')) || pg_temp.as_(10, pg_temp.mv(3, 'in_progress')) || pg_temp.as_(10, pg_temp.mv(3, 'submitted')),
  '111', 'times: acknowledge, start, submit');
select ok((select acknowledged_at = now() and started_at = now() and submitted_at = now() and reviewed_at is null and approved_at is null and first_pass is null
           from public.tasks where id = pg_temp.t(3)), 'times: each step time is the database''s, the outcome still open');
select is(pg_temp.as_(9, format($q$ update public.tasks set acknowledged_at = '2020-01-01' where id = %L $q$, pg_temp.t(3))) || ' ' ||
          pg_temp.as_(9, format($q$ update public.tasks set started_at = '2020-01-01' where id = %L $q$, pg_temp.t(3))) || ' ' ||
          pg_temp.as_(9, format($q$ update public.tasks set submitted_at = '2020-01-01' where id = %L $q$, pg_temp.t(3))) || ' ' ||
          pg_temp.as_(9, format($q$ update public.tasks set reviewed_at = '2020-01-01' where id = %L $q$, pg_temp.t(3))) || ' ' ||
          pg_temp.as_(9, format($q$ update public.tasks set closed_at = '2020-01-01' where id = %L $q$, pg_temp.t(3))),
  '42501 42501 42501 42501 42501', 'times: the Team Lead types none of the step times by hand');
select is(pg_temp.as_(10, format($q$ update public.tasks set status = 'in_progress', started_at = '2020-01-01' where id = %L $q$, pg_temp.t(3))), '42501',
  'times: nor does the assignee, even with a move (started_at was already set)');
select pg_temp.mk(13);
select is(pg_temp.as_(10, pg_temp.mv(13, 'acknowledged')) || ' ' || pg_temp.as_(9, format($q$ update public.tasks set acknowledged_at = '2020-01-01' where id = %L $q$, pg_temp.t(13))),
  '1 42501', 'times: acknowledged_at cannot be retyped while the task stays acknowledged');
select is(pg_temp.as_(9, pg_temp.mv(3, 'under_review')) || pg_temp.as_(9, pg_temp.mv(3, 'approved', null, null, 5)) || pg_temp.as_(10, pg_temp.mv(3, 'closed')),
  '111', 'times: start review, approve, the assignee closes');
select ok((select reviewed_at = now() and approved_at = now() and first_pass and closed_at = now() from public.tasks where id = pg_temp.t(3)),
  'times: reviewed_at, approved_at, closed_at the database''s; approved in round 1 = first pass');
-- P1-T14 round 2 (decided behaviour changed: security H-1, M-1): a task is filed only as draft or
-- assigned, so the fixture files it assigned (was submitted) with its own step times; D2 fixed (TODO removed).
select is(pg_temp.ins(10, 9, '', ', status, acknowledged_at, started_at, submitted_at', ', ''assigned'', ''2020-01-01'', ''2020-01-02'', ''2020-01-03''', 'QA typed'),
  '1', 'times: (fixture) a Team Lead files a task, sending its own step times');
select is((select concat_ws(' ', acknowledged_at::date, started_at::date, submitted_at::date) from public.tasks where title = 'QA typed'), '',
  'times: on insert the step times the caller sent are not kept');

-- ---- first_pass --------------------------------------------------------------------------------------
select pg_temp.mk(4, 'submitted');
select is(pg_temp.as_(9, pg_temp.mv(4, 'changes_requested', 'fix 1')) || pg_temp.as_(10, pg_temp.mv(4, 'in_progress')) || pg_temp.as_(10, pg_temp.mv(4, 'submitted'))
          || pg_temp.as_(9, pg_temp.mv(4, 'changes_requested', 'fix 2')) || pg_temp.as_(10, pg_temp.mv(4, 'in_progress')) || pg_temp.as_(10, pg_temp.mv(4, 'submitted'))
          || pg_temp.as_(9, pg_temp.mv(4, 'approved')), '1111111', 'first_pass: two change rounds then approval');
select is((select first_pass::text from public.tasks where id = pg_temp.t(4)), 'false', 'first_pass: false after changes were requested');
select is((select string_agg(round || ':' || decision || ':' || coalesce(note, '-'), ',' order by round) from public.reviews where record_type = 'task' and record_id = pg_temp.t(4)),
  '1:changes_requested:fix 1,2:changes_requested:fix 2,3:approved:-', 'reviews: three rounds, with the notes');
select pg_temp.mk(5, 'submitted');
select is(pg_temp.as_(9, pg_temp.mv(5, 'changes_requested', 'n', null, 2)), '1', 'reviews: a change request may carry a score');
select is((select score || ' ' || note || ' ' || (reviewer_id = pg_temp.pid(9))::text || ' ' || (decided_at = now())::text
           from public.reviews where record_id = pg_temp.t(5)), '2 n true true', 'reviews: score, note, reviewer and decision time stored');

-- ---- F4 the reviewer rule ----------------------------------------------------------------------------
select pg_temp.mk(6, 'assigned', 9, 2);
select is(pg_temp.as_(9, pg_temp.mv(6, 'acknowledged')) || pg_temp.as_(2, format('update public.tasks set assignee_id = %L where id = %L', pg_temp.pid(10), pg_temp.t(6)))
          || pg_temp.as_(10, pg_temp.mv(6, 'in_progress')) || pg_temp.as_(10, pg_temp.mv(6, 'submitted')), '1111', 'F4: the TL acknowledges its task, the BH hands it on, the Employee submits');
select is(pg_temp.as_(9, pg_temp.mv(6, 'approved')) || ' ' || pg_temp.as_(9, pg_temp.mv(6, 'changes_requested', 'x')), '42501 42501',
  'F4: acknowledging as the assignee counts as working on it: the TL decides neither way');
select pg_temp.mk(7, 'assigned', 9, 2);
select is(pg_temp.as_(9, pg_temp.mv(7, 'in_progress')) || pg_temp.as_(2, format('update public.tasks set assignee_id = %L, reviewer_id = %L where id = %L', pg_temp.pid(10), pg_temp.pid(9), pg_temp.t(7)))
          || pg_temp.as_(10, pg_temp.mv(7, 'submitted')), '111', 'F4: the TL works its task, then is named reviewer after the hand-over');
select is(pg_temp.as_(9, pg_temp.mv(7, 'approved')) || ' ' || pg_temp.as_(9, format($q$ update public.tasks set status = 'approved' where id = %L $q$, pg_temp.t(7)))
          || ' ' || pg_temp.as_(2, pg_temp.mv(7, 'approved')), '42501 42501 1',
  'F4: being the named reviewer does not help, through task_move or a direct update; the BH decides');
select is(pg_temp.as_(8, format($q$ insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, due_at, brand_id)
  select %L, '', 'AM own', d.id, d.unit_id, %L, %L, now() + interval '2 days', 'b0000000-0000-4000-8000-000000000001'
  from public.departments d where d.code = 'social_media' $q$, pg_temp.t(8), pg_temp.pid(8), pg_temp.pid(8)))
  -- P1-T14 round 2b (security N-1): the sent id is replaced, so the task is moved to t(8) as the owner first.
  || pg_temp.rekey(8, 'AM own')
  || pg_temp.as_(8, pg_temp.mv(8, 'in_progress')) || pg_temp.as_(8, format('update public.tasks set assignee_id = %L where id = %L', pg_temp.pid(10), pg_temp.t(8)))
  || pg_temp.as_(2, format('update public.tasks set assignee_id = %L where id = %L', pg_temp.pid(10), pg_temp.t(8)))
  || pg_temp.as_(10, pg_temp.mv(8, 'submitted')), '114250111',
  'F4: the AM files a brand task for itself and starts it; it cannot hand it on itself (P1-T04b N-3: the assignee side never reassigns; round 2, was 1), so the BH does');
select is(pg_temp.as_(8, pg_temp.mv(8, 'approved')) || ' ' || pg_temp.as_(9, pg_temp.mv(8, 'approved')), '42501 1', 'F4: the AM does not approve; the TL does');
select pg_temp.mk(9);
-- P1-T14 round 2b (security N-2, coordinator decision 3): the person who made the submit move does not
-- approve, so the TL's approval after submitting on the assignee's behalf is now refused (was 1).
select is(pg_temp.as_(9, pg_temp.mv(9, 'in_progress')) || pg_temp.as_(9, pg_temp.mv(9, 'submitted')) || pg_temp.as_(9, pg_temp.mv(9, 'approved')), '1142501',
  'F4, N-2: an approver who moved the steps on the assignee''s behalf was never the assignee, but having submitted it, does not approve it (round 2b; was 111)');

-- ---- history and reviews only from status moves ------------------------------------------------------
select pg_temp.mk(10, 'in_progress');
select is(pg_temp.as_(9, format($q$ insert into public.task_events (task_id, actor_id, kind, to_value) values (%L, %L, 'status', 'approved') $q$, pg_temp.t(10), pg_temp.pid(9)))
  || ' ' || pg_temp.as_(9, format($q$ insert into public.task_events (task_id, actor_id, kind, to_value) values (%L, %L, 'assignee', %L) $q$, pg_temp.t(10), pg_temp.pid(9), pg_temp.pid(9)))
  || ' ' || pg_temp.as_(9, format($q$ insert into public.task_events (task_id, actor_id, kind, to_value) values (%L, %L, 'reviewer', %L) $q$, pg_temp.t(10), pg_temp.pid(9), pg_temp.pid(9))),
  '42501 42501 42501', 'history: status, assignee and reviewer events cannot be written by hand');
select is(pg_temp.as_(10, format($q$ insert into public.task_events (task_id, actor_id, kind, note) values (%L, %L, 'note', 'n') $q$, pg_temp.t(10), pg_temp.pid(9))),
  '42501', 'history: a note only in one''s own name');
select is(pg_temp.as_(9, format($q$ update public.task_events set note = 'x' where task_id = %L $q$, pg_temp.t(10))), '42501', 'history: nobody edits events (no UPDATE grant on task_events since P1-T07 round 2, security M-1: refused, not 0 rows)');
-- P1-T14 round 2: D3 fixed (TODO removed).
select is(pg_temp.as_(10, format($q$ insert into public.task_events (task_id, actor_id, kind, from_value, to_value) values (%L, %L, 'Status', 'submitted', 'approved') $q$, pg_temp.t(10), pg_temp.pid(10))),
  '42501', 'history: a look-alike status event (kind ''Status'') cannot be written by hand');
select is(pg_temp.as_(10, format($q$ insert into public.task_events (task_id, actor_id, kind, at, note) values (%L, %L, 'note', '2020-01-01', 'backdated') $q$, pg_temp.t(10), pg_temp.pid(10))),
  '42501', 'history: a note cannot be backdated');
select is(pg_temp.as_(9, format($q$ insert into public.reviews (record_type, record_id, reviewer_id, decision) values ('task', %L, %L, 'approved') $q$, pg_temp.t(10), pg_temp.pid(9)))
  || ' ' || pg_temp.as_(10, format($q$ insert into public.reviews (record_type, record_id, reviewer_id, decision) values ('task', %L, %L, 'approved') $q$, pg_temp.t(10), pg_temp.pid(10))),
  '42501 42501', 'reviews: no task review by hand, reviewer or assignee');
select is(pg_temp.as_(9, format($q$ update public.reviews set note = 'changed', score = 5 where record_type = 'task' and record_id = %L $q$, pg_temp.t(4)))
  || ' ' || pg_temp.as_(9, format($q$ update public.reviews set record_type = 'milestone' where record_type = 'task' and record_id = %L $q$, pg_temp.t(4))),
  '0 0', 'reviews: the trigger-written review is not edited, nor moved to another record type');
select is((select count(*)::int from public.task_events where task_id = pg_temp.t(4) and kind = 'status'), 7, 'history: one status event per move (7 on task 4)');

-- ---- keys --------------------------------------------------------------------------------------------
select is(pg_temp.ins(10, 9, null, '', '', 'QA key'), '1', 'keys: no key sent');
-- P1-T14 round 2 (decided behaviour changed: QA D1, security M-3): keys come from a sequence (gaps are
-- possible: a refused insert may use a number), and a key a signed-in caller sends is replaced, so a
-- sent duplicate is neither refused nor an oracle (was KG-<highest + 1> and 23505).
select ok((select key ~ '^KG-[0-9]+$' and (select count(*) from public.tasks k where k.key = t.key) = 1 from public.tasks t where title = 'QA key'),
  'keys: KG-<n> from the sequence, used by no other task');
select is(pg_temp.ins(10, 9, (select key from public.tasks where title = 'QA key'), '', '', 'QA dup key'), '1',
  'keys: a duplicate key sent by a caller is replaced, not refused (no oracle)');
select ok((select key <> (select key from public.tasks where title = 'QA key') from public.tasks where title = 'QA dup key'),
  'keys: the duplicate got the database''s own key');

-- ---- task_move ---------------------------------------------------------------------------------------
select pg_temp.mk(11, 'in_progress');
select is(pg_temp.as_(10, pg_temp.mv(11, 'in_progress')), '42501', 'task_move: a move to the current status is refused');
select is(pg_temp.as_(9, pg_temp.mv(11, 'approved', null, null, 0)) || ' ' || pg_temp.as_(9, pg_temp.mv(11, 'approved', null, null, 6)), '22023 22023', 'task_move: score 1 to 5');
select is(pg_temp.as_(9, pg_temp.mv(11, 'changes_requested', repeat('a', 2001))), '22023', 'task_move: note at most 2000 characters');
select is(pg_temp.as_(13, pg_temp.mv(11, 'cancelled', 'x')) || ' ' || pg_temp.as_(13, format('select * from public.task_move(%L, %L, %L)', gen_random_uuid(), 'cancelled', 'x')),
  '42501 42501', 'task_move: hidden and missing tasks answer the same');
select pg_temp.mk(12, 'submitted');
select is(pg_temp.as_(9, pg_temp.mv(12, 'changes_requested', 'a note that must not linger', null, 3)), '1', 'task_move: (fixture) a change request with a note and a score');
select is(coalesce(current_setting('kiganto.task_note', true), '') || coalesce(current_setting('kiganto.task_score', true), ''), '',
  'task_move: the note and score settings are cleared after the call');
select ok(not has_function_privilege('anon', 'public.task_move(uuid, public.task_status, text, uuid, integer)', 'execute'), 'task_move: not for anon');
-- P1-T14 round 2: D4 fixed (TODO removed).
select is(pg_temp.as_(9, pg_temp.mv(11, 'cancelled', E'\n\t')), '23514', 'task_move: a reason of tabs and newlines is no reason');

-- ---- alerts through these triggers (P1-T13 rules, alerts.run) ----------------------------------------
select pg_temp.mk(20, 'in_progress');
select pg_temp.mk(21, 'in_progress');
select is(pg_temp.as_(10, pg_temp.mv(20, 'blocked', 'brief missing', 9)) || pg_temp.as_(10, pg_temp.mv(21, 'submitted')), '11', 'alerts: block one task, submit another');
select ok(alerts.run('15m', now() + interval '4 days') is not null, 'alerts: the 15m run, four days on');
select is(pg_temp.al(20) || ' | ' || pg_temp.al(21), 'task_blocked=open,task_overdue=open | task_overdue=open,task_review_waiting=open',
  'alerts: blocked (from the blocked event), overdue, and review waiting (from submitted_at) open');
select is(pg_temp.as_(10, pg_temp.mv(20, 'in_progress')) || pg_temp.as_(9, pg_temp.mv(21, 'approved')), '11', 'alerts: resume one, approve the other');
select ok(alerts.run('15m', now() + interval '4 days') is not null, 'alerts: run again');
select is(pg_temp.al(20) || ' | ' || pg_temp.al(21), 'task_blocked=auto_resolved,task_overdue=open | task_overdue=auto_resolved,task_review_waiting=auto_resolved',
  'alerts: they clear with the moves; the resumed task is still overdue');
select pg_temp.mk(22, 'in_progress');
select is(pg_temp.as_(10, pg_temp.mv(22, 'blocked', 'b', 9)), '1', 'alerts: (fixture) a third task is blocked');
select is((select count(*)::int from alerts.rule_task_blocked(now() + interval '4 days') h where h.record_id = pg_temp.t(22)), 1,
  'alerts: task_blocked hits it four days on');
-- P1-T14 round 2 (decided behaviour changed: QA D3, security M-2): the assignee's forged note is refused
-- (was 1); the rule's own guard (06b, kind = 'status') is checked with the same row written by trusted
-- code. D3 fixed (TODO removed).
select is(pg_temp.as_(10, format($q$ insert into public.task_events (task_id, actor_id, kind, to_value, at) values (%L, %L, 'comment_link', 'blocked', now() + interval '30 days') $q$, pg_temp.t(22), pg_temp.pid(10))),
  '42501', 'alerts: the assignee cannot add a note event with to_value blocked, dated a month ahead');
insert into public.task_events (task_id, actor_id, kind, to_value, at) values (pg_temp.t(22), pg_temp.pid(10), 'comment_link', 'blocked', now() + interval '30 days');
select is((select count(*)::int from alerts.rule_task_blocked(now() + interval '4 days') h where h.record_id = pg_temp.t(22)), 1,
  'alerts: the assignee cannot hide its own task_blocked alert with a note event');

-- ---- tasks.create_recurring --------------------------------------------------------------------------
insert into public.task_templates (id, name, department_id, items, recurrence) values
  ('99150000-0000-4000-8000-000000000001', 'QA last day', (select id from public.departments where code = 'social_media'), '[{"title": "QA month end"}]', 'FREQ=MONTHLY;BYMONTHDAY=-1'),
  ('99150000-0000-4000-8000-000000000002', 'QA weekend', (select id from public.departments where code = 'social_media'), '[{"title": "QA weekend"}]', 'FREQ=WEEKLY;BYDAY=SA,SU'),
  ('99150000-0000-4000-8000-000000000003', 'QA lower', (select id from public.departments where code = 'social_media'), '[{"title": "QA prefix"}]', 'rrule:freq=weekly;byday=we'),
  ('99150000-0000-4000-8000-000000000004', 'QA daily byday', (select id from public.departments where code = 'social_media'), '[{"title": "QA x"}]', 'FREQ=DAILY;BYDAY=MO'),
  ('99150000-0000-4000-8000-000000000005', 'QA count', (select id from public.departments where code = 'social_media'), '[{"title": "QA y"}]', 'FREQ=DAILY;COUNT=3'),
  ('99150000-0000-4000-8000-000000000006', 'QA bad items', (select id from public.departments where code = 'social_media'), '[{"title": ""}, 5, {"effort": "zz", "title": " QA trimmed ", "offset_days": "-3"}]', 'FREQ=WEEKLY;BYDAY=TU');
select is(tasks.create_recurring('2027-02-24'), 6, 'job: 24 Feb to 3 Mar 2027: month end 1, weekend 2, lower-case RRULE: prefix 2 Wednesdays, bad items 1; unsupported skipped');
select is(tasks.create_recurring('2027-02-24'), 0, 'job: a second run the same day files nothing');
select is((select string_agg(to_char(t.due_at at time zone 'Asia/Kolkata', 'Dy DD HH24:MI'), ',' order by t.due_at) from public.tasks t
           where t.template_id in ('99150000-0000-4000-8000-000000000001', '99150000-0000-4000-8000-000000000002')),
  'Sat 27 18:30,Mon 01 18:30,Mon 01 18:30', 'job: 28 Feb (a Sunday, the last day) and the Sunday occurrence move to Monday; the TL works Saturdays');
select is((select '[' || t.title || '] ' || t.effort from public.tasks t where t.template_id = '99150000-0000-4000-8000-000000000006'), '[QA trimmed] s',
  'job: blank and non-object items skipped, title trimmed, unknown effort is s, negative offset ignored');
-- P1-T14 round 2: D5 fixed (TODO removed).
update public.tasks set title = title || ' (renamed)' where template_id = '99150000-0000-4000-8000-000000000003';
select is(tasks.create_recurring('2027-02-24'), 0, 'job: renaming a filed task does not make the next run file it again');

-- ---- keys sent by callers (last: a poisoned key stops later inserts in this transaction) -------------
-- P1-T14 round 2: D1 fixed (TODO removed).
select is(pg_temp.ins(10, 10, 'KG-999999999999999') || ' ' || pg_temp.ins(10, 9, null) || ' ' || pg_temp.ins(10, 9, null), '1 1 1',
  'keys: an Employee''s self-task with a 15-digit key does not stop the next tasks from getting keys');
select is(pg_temp.as_(9, format($q$ update public.tasks set key = 'KG-1' where id = %L $q$, pg_temp.t(10))), '42501', 'keys: a key is the system''s, not renamed by hand');
-- P1-T14 round 2: the expected count is 4, not 1 (the TODO never ran green): the window 3 to 10 March adds
-- the Wednesday 10th (lower-case RRULE), Saturday 6th and Sunday 7th (weekend template) and Tuesday 9th
-- (bad-items template); 3 March is already filed.
select is(pg_temp.job('2027-03-03'), '4', 'job: after such a key the daily job still files (the occurrences that entered the window)');

-- ---- round 2 re-check: projects.value accessor keeps its row check (mutant: can_see_project dropped) ---
-- A Tech project: Finance (a value role, round 2b) sees no project, so the accessor gives no row; the
-- Business Head (sees every project) gets its value. (Round 2b: the Team Lead is no longer a value role,
-- so Finance replaces it here and the assertion still kills the mutant.)
insert into public.projects (id, code, unit_id, department_id, name, kind, owner_id, value)
select '99140000-0000-4000-8000-00000000f001', 'QA14V-1', d.unit_id, d.id, 'QA value tech', 'internal', pg_temp.pid(2), 777
from public.departments d where d.code = 'tech';
select is(pg_temp.as_(13, $q$ select * from private.projects_hidden('99140000-0000-4000-8000-00000000f001') $q$) || ' '
          || pg_temp.as_(2, $q$ select * from private.projects_hidden('99140000-0000-4000-8000-00000000f001') $q$),
  '0 1', 'projects.value: the accessor answers only on a project the caller can see (Finance, which sees no project: no row; BH: one)');

-- ---- re-check 2 (mutant: N-2 checked only when the task is moved from submitted) -------------------------
-- The person who submitted does not approve through under_review either; the Business Head does.
select pg_temp.mk(90);
select is(pg_temp.as_(10, pg_temp.mv(90, 'acknowledged')) || pg_temp.as_(10, pg_temp.mv(90, 'in_progress'))
          || pg_temp.as_(9, pg_temp.mv(90, 'submitted')) || pg_temp.as_(9, pg_temp.mv(90, 'under_review'))
          || ' ' || pg_temp.as_(9, pg_temp.mv(90, 'approved', null, null, 4))
          || ' ' || pg_temp.as_(2, pg_temp.mv(90, 'approved', null, null, 4)),
  '1111 42501 1', 'N-2: the TL who submitted on the assignee''s behalf and opened the review does not approve; the BH does (re-check 2)');

select * from finish();
rollback;

-- P5 notify (docs/03 §6, docs/03a): who is told about a task and a decision, once, in which words; who is not; that a message
-- which cannot be written stops nothing; and what 2,000 tasks in one statement cost. Fictional fixtures, rolled back.
begin;
select plan(54);

create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.k(n int) returns uuid language sql immutable as $$
  select ('d4400000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
-- act: a statement as somebody, kept; 'ok <rows>' or the refusal.
create function pg_temp.act(who int, q text) returns text language plpgsql as $$
declare n bigint; res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(who), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := 'ok ' || n;
  exception when others then res := sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- told: what was written since the last look: person kind reason title | body | link, in order.
create temp table seen (id uuid primary key);
-- A year after a day is left out here: it is there or not, by the year of the run (04_message_fixes has it).
create function pg_temp.told() returns text language plpgsql as $$
declare v text;
begin
  select coalesce(string_agg(concat_ws(' ', right(n.recipient_id::text, 2), n.kind, n.reason, n.title || ' | ' || coalesce(n.body, '-') || ' | '
           || n.link_path || coalesce('?' || n.link_query, '')), E'\n' order by n.recipient_id, n.kind), '-') into v
  from public.notifications n where n.id not in (select s.id from seen s);
  insert into seen select n.id from public.notifications n on conflict do nothing;
  return regexp_replace(v, '( [A-Z][a-z]{2}) 20\d\d(?=[,.])', '\1', 'g');
end $$;
create function pg_temp.new_task(n int, who int, to_ int, due text default '2027-03-05 18:30', reviewer int default null, st text default 'assigned')
  returns text language sql as $$
  select pg_temp.act(who, format('insert into public.tasks (title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, status, due_at)
      select %L, d.id, d.unit_id, %L, %L, %L, %L, %L from public.departments d where d.code = ''social_media''',
    'NT task ' || n, pg_temp.p(who), pg_temp.p(to_), pg_temp.p(reviewer), st, (due::timestamp at time zone 'Asia/Kolkata'))) $$;
create function pg_temp.id(n int) returns uuid language sql volatile as $$ select id from public.tasks where title = 'NT task ' || n $$;
create function pg_temp.key(n int) returns text language sql volatile as $$ select key from public.tasks where title = 'NT task ' || n $$;
create function pg_temp.move(n int, who int, st text, note text default null) returns text language sql as $$
  select pg_temp.act(who, format('select * from public.task_move(%L, %L, %L)', pg_temp.id(n), st, note)) $$;

update public.people set auth_user_id = id where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
-- A second Employee in the team.
insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status, auth_user_id)
select pg_temp.p(41), 'nt41.fixture@kigantoglobal.test', 'Naina Fixture', 'Naina F.', 'employee', d.unit_id, d.id, pg_temp.p(9), 'active', pg_temp.p(41)
from public.departments d where d.code = 'social_media';
insert into seen select id from public.notifications;

-- ======== the way of a task ========
select is(pg_temp.new_task(1, 9, 10), 'ok 1', 'the Team Lead files a task');
select is(pg_temp.told(), format('10 task_assigned assigned Isha T. gave you a task: %1$s · NT task 1 | Due Fri 5 Mar, 6:30 pm. | /tasks/%1$s', pg_temp.key(1)),
  'the assignee is told, nobody else');
select is(pg_temp.move(1, 10, 'acknowledged') || pg_temp.move(1, 10, 'in_progress') || pg_temp.told(), 'ok 1ok 1-', 'acknowledged and started: no message');
select is(pg_temp.move(1, 10, 'submitted'), 'ok 1', 'handed in, no reviewer named');
select is(pg_temp.told(), format('09 task_submitted review Ready for your review: %1$s · NT task 1 | From Jai T., due Fri 5 Mar, 6:30 pm. | /tasks/%1$s', pg_temp.key(1)),
  'the department''s lead is told');
select is(pg_temp.move(1, 9, 'changes_requested', 'Use the new logo'), 'ok 1', 'sent back');
select is(pg_temp.told(), format('10 task_returned review Isha T. asked for changes: %1$s · NT task 1 | Use the new logo | /tasks/%1$s', pg_temp.key(1)),
  'the assignee is told what to change');
select is((select priority::text from public.notifications where kind = 'task_returned' and recipient_id = pg_temp.p(10) and record_id = pg_temp.id(1)), 'high', 'at the priority of docs/03a');
select is(pg_temp.move(1, 10, 'in_progress') || pg_temp.move(1, 10, 'submitted') || pg_temp.move(1, 9, 'approved'), 'ok 1ok 1ok 1', 'done again, and approved');
select is(pg_temp.told(), format('09 task_submitted review Ready for your review: %1$s · NT task 1 | From Jai T., due Fri 5 Mar, 6:30 pm. | /tasks/%1$s
10 task_approved review Isha T. approved %1$s · NT task 1 | - | /tasks/%1$s', pg_temp.key(1)), 'the lead, then the assignee');

-- ======== a reviewer, a change of hands, the edit form ========
select is(pg_temp.new_task(2, 9, 10, reviewer => 3), 'ok 1', 'a task with a reviewer');
select pg_temp.told() as _ \g /dev/null
select is(pg_temp.move(2, 10, 'acknowledged') || pg_temp.move(2, 10, 'in_progress') || pg_temp.move(2, 10, 'submitted'), 'ok 1ok 1ok 1', 'handed in');
select ok(pg_temp.told() like '03 task_submitted review Ready for your review: %', 'the reviewer is told, not the lead');
select is(pg_temp.act(9, format('update public.tasks set reviewer_id = %L where id = %L', pg_temp.p(2), pg_temp.id(2))), 'ok 1', 'another reviewer while it waits');
select ok(pg_temp.told() like '02 task_submitted review %', 'who is told');
select is(pg_temp.new_task(3, 9, 10), 'ok 1', 'a third task');
select pg_temp.told() as _ \g /dev/null
select is(pg_temp.act(9, format($q$ update public.tasks set assignee_id = %L, due_at = '2027-03-08 18:30+05:30', title = 'NT task 3' where id = %L $q$, pg_temp.p(41), pg_temp.id(3))),
  'ok 1', 'a form that changes the assignee and the due date together');
select is(pg_temp.told(), format('41 task_assigned assigned Isha T. gave you a task: %1$s · NT task 3 | Due Mon 8 Mar, 6:30 pm. | /tasks/%1$s', pg_temp.key(3)),
  'one message, to the new assignee, with the new date');
select is(pg_temp.act(9, format($q$ update public.tasks set due_at = '2027-03-09 18:30+05:30', priority = 'high' where id = %L $q$, pg_temp.id(3))) || pg_temp.told(), 'ok 1-',
  'another date or priority: no message of its own');
select is(pg_temp.new_task(4, 9, 10, st => 'draft') || pg_temp.told(), 'ok 1-', 'a draft tells nobody');
select is(pg_temp.act(9, format($q$ update public.tasks set status = 'assigned' where id = %L $q$, pg_temp.id(4))), 'ok 1', 'until it is given out');
select ok(pg_temp.told() like '10 task_assigned %', 'then the assignee is told');

-- ======== quiet ========
select is(pg_temp.new_task(5, 10, 10) || pg_temp.told(), 'ok 1-', 'a task for oneself: no message');
insert into public.tasks (title, department_id, unit_id, assigned_by, assignee_id, status, due_at)
  select 'NT task 6', d.id, d.unit_id, pg_temp.p(9), pg_temp.p(10), 'assigned', '2027-03-05 18:30+05:30' from public.departments d where d.code = 'social_media';
select is(pg_temp.told(), '-', 'nobody signed in (a job, a migration): no message');
select set_config('kiganto.import_sheet', 'tasks', true) as _ \g /dev/null
-- As the owner with somebody's claims: what the import function does.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(2), 'role', 'authenticated')::text, true) as _ \g /dev/null
insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, status, due_at)
  select 'NT-7', 'NT task 7', d.id, d.unit_id, pg_temp.p(9), pg_temp.p(10), 'assigned', '2027-03-05 18:30+05:30' from public.departments d where d.code = 'social_media';
insert into public.decisions (title, owner_id, decider_id, required_by) values ('NT loaded', pg_temp.p(4), pg_temp.p(1), '2027-03-05');
select is(pg_temp.told(), '-', 'an import tells nobody');
select set_config('kiganto.import_sheet', '', true), set_config('kiganto.handover', pg_temp.p(41)::text, true) as _ \g /dev/null
update public.tasks set assignee_id = pg_temp.p(41) where title = 'NT task 6';
select is(pg_temp.told(), '-', 'nor a hand-over, which sends its own');
select set_config('kiganto.handover', '', true) as _ \g /dev/null
insert into public.task_templates (id, name, department_id, items, recurrence)
  select pg_temp.k(1), 'NT weekly', d.id, '[{"title": "NT recurring"}]', 'FREQ=DAILY' from public.departments d where d.code = 'social_media';
select cmp_ok(tasks.create_recurring('2027-03-01'), '>', 3, 'recurring tasks are filed');
select is((select count(*)::int from public.notifications where kind = 'task_assigned' and id not in (select id from seen)), 0, 'and tell nobody, also when a signed-in person starts the job');
select set_config('request.jwt.claims', '', true) as _ \g /dev/null
select pg_temp.told() as _ \g /dev/null

-- ======== many at once ========
select is(pg_temp.act(9, format($q$ insert into public.tasks (title, department_id, unit_id, assigned_by, assignee_id, status, due_at)
  select 'NT batch ' || g, d.id, d.unit_id, %L, case when g %% 2 = 0 then %L else %L end::uuid, 'assigned', '2027-03-05 18:30+05:30'::timestamptz + g * interval '1 day'
  from public.departments d, generate_series(1, 5) g where d.code = 'social_media' $q$, pg_temp.p(9), pg_temp.p(10), pg_temp.p(41))), 'ok 5', 'five tasks in one statement');
select is(pg_temp.told(), '10 task_assigned assigned Isha T. gave you 2 tasks | The first is due Sun 7 Mar, 6:30 pm. | /tasks?view=mine
41 task_assigned assigned Isha T. gave you 3 tasks | The first is due Sat 6 Mar, 6:30 pm. | /tasks?view=mine', 'one message a person, naming none of them');
create temp table took (what text, ms numeric);
do $$
declare t timestamptz;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(9), 'role', 'authenticated')::text, true);
  t := clock_timestamp();
  insert into public.tasks (title, department_id, unit_id, assigned_by, assignee_id, status, due_at)
  select 'NT bulk ' || g, d.id, d.unit_id, pg_temp.p(9), pg_temp.p(10), 'assigned', '2027-03-20 18:30+05:30'
  from public.departments d, generate_series(1, 2000) g where d.code = 'social_media';
  insert into took values ('with', extract(epoch from clock_timestamp() - t) * 1000);
  perform set_config('kiganto.handover', 'x', true);
  t := clock_timestamp();
  insert into public.tasks (title, department_id, unit_id, assigned_by, assignee_id, status, due_at)
  select 'NT silent ' || g, d.id, d.unit_id, pg_temp.p(9), pg_temp.p(10), 'assigned', '2027-03-20 18:30+05:30'
  from public.departments d, generate_series(1, 2000) g where d.code = 'social_media';
  insert into took values ('without', extract(epoch from clock_timestamp() - t) * 1000);
  perform set_config('kiganto.handover', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
select diag('2,000 tasks: ' || string_agg(what || ' ' || round(ms) || ' ms', ', ')) from took;
select is(pg_temp.told(), '10 task_assigned assigned Isha T. gave you 2000 tasks | The first is due Sat 20 Mar, 6:30 pm. | /tasks?view=mine', '2,000 tasks: one message');
select cmp_ok((select ms from took where what = 'with'), '<', (select ms * 1.5 + 500 from took where what = 'without'), 'and hardly any time');

-- ======== who cannot open it, who covers, who cannot be told ========
insert into public.delegations (from_person_id, to_person_id, covers, starts_on, ends_on)
  values (pg_temp.p(9), pg_temp.p(41), '{approvals}', private.today(), private.today() + 1);
select is(pg_temp.new_task(8, 9, 10) || pg_temp.move(8, 10, 'acknowledged') || pg_temp.move(8, 10, 'in_progress'), 'ok 1ok 1ok 1', 'a task while the lead is covered');
select pg_temp.told() as _ \g /dev/null
select is(pg_temp.move(8, 10, 'submitted'), 'ok 1', 'handed in');
select is((select string_agg(right(recipient_id::text, 2) || ' ' || coalesce(right(on_behalf_of::text, 2), '-'), ', ' order by recipient_id)
           from public.notifications where kind = 'task_submitted' and id not in (select id from seen)), '09 -, 41 09', 'who covers the lead''s approvals gets a copy');
select ok((select n.title like 'Ready for your review: %' = threads.person_sees(n.recipient_id, 'task', pg_temp.id(8), null)
           from public.notifications n where n.kind = 'task_submitted' and n.on_behalf_of is not null and n.id not in (select id from seen)),
  'which names the task only to somebody who can open it');
select pg_temp.told() as _ \g /dev/null
create temp table whole as select pg_get_functiondef(p.oid) as def from pg_proc p where p.oid::regproc::text = 'threads.notify';
do $$ begin execute (select replace(def, 'if not found then', 'if true then') from whole); end $$;
select is(pg_temp.new_task(9, 9, 10) || pg_temp.move(9, 10, 'acknowledged') || pg_temp.move(9, 10, 'in_progress') || pg_temp.move(9, 10, 'submitted'),
  'ok 1ok 1ok 1ok 1', 'a message that cannot be written stops no change');
select is(pg_temp.act(4, format($q$ insert into public.decisions (title, owner_id, decider_id, required_by) values ('NT broken', %L, %L, '2027-03-05') $q$, pg_temp.p(4), pg_temp.p(2))),
  'ok 1', 'of a decision neither');
do $$ begin execute (select def from whole); end $$;
select is(pg_temp.told(), '-', 'and nothing was written');

-- ======== due in 24 hours ========
insert into public.tasks (title, department_id, unit_id, assigned_by, assignee_id, status, due_at, created_at, source)
  select 'NT soon ' || v.n, d.id, d.unit_id, pg_temp.p(9), pg_temp.p(v.who), v.st::public.task_status, v.due::timestamptz, v.made::timestamptz, v.src::public.task_source
  from public.departments d, (values
    (1, 10, 'in_progress', '2028-06-07 18:30+05:30', '2028-06-01 10:00+05:30', 'manual'),
    (2, 10, 'blocked', '2028-06-07 17:00+05:30', '2028-06-01 10:00+05:30', 'manual'),
    (3, 41, 'assigned', '2028-06-07 18:30+05:30', '2028-06-01 10:00+05:30', 'manual'),
    (4, 9, 'submitted', '2028-06-07 18:30+05:30', '2028-06-01 10:00+05:30', 'manual'),
    (5, 9, 'assigned', '2028-06-08 09:30+05:30', '2028-06-01 10:00+05:30', 'manual'),
    (6, 8, 'assigned', '2028-06-07 18:30+05:30', '2028-06-07 09:00+05:30', 'manual')) v(n, who, st, due, made, src) where d.code = 'social_media';
select is(private.tell_tasks_due_soon('2028-06-06 18:30+05:30'), 2, 'two people have work due in the next 24 hours');
select is(pg_temp.told(), (select format('10 task_due_soon owner 2 of your tasks are due in the next 24 hours | The first is due Wed 7 Jun, 5:00 pm. | /tasks?view=mine
41 task_due_soon owner Due soon: %1$s · NT soon 3 | Due Wed 7 Jun, 6:30 pm. | /tasks/%1$s', key) from public.tasks where title = 'NT soon 3'),
  'one message each: not what was handed in, not earlier, not what was given less than a day before');
select is(private.tell_tasks_due_soon('2028-06-06 18:30+05:30')::text || pg_temp.told(), '0-', 'once');
update public.tasks set due_at = '2028-06-08 18:30+05:30' where title = 'NT soon 3';
select is(private.tell_tasks_due_soon('2028-06-07 18:30:00+05:30')::text, '2', 'a day later: the next one, and the one with a new due time');
select ok(pg_temp.told() like '09 task_due_soon % NT soon 5 %41 task_due_soon % NT soon 3 %', 'each to its assignee');
update public.tasks set source = 'recurring', due_at = '2028-06-09 12:00+05:30', created_at = '2028-06-09 00:15+05:30' where title = 'NT soon 6';
select is(private.tell_tasks_due_soon('2028-06-09 00:30+05:30'), 1, 'a recurring task of the same day: filed without a message, so the lead gets this one');
select pg_temp.told() as _ \g /dev/null

-- The job, only on staging and production.
select throws_ok($$ select private.schedule_due_soon_job() $$, '55000', null, 'the job is refused outside staging and production');
select set_config('app.environment', 'staging', true) as _ \g /dev/null
select private.schedule_due_soon_job() as _ \g /dev/null
select results_eq($$ select schedule::text, command::text from cron.job where jobname = 'kiganto-tasks-due-soon' $$,
  $$ values ('*/15 * * * *', 'set client_min_messages = error; set statement_timeout = ''15min''; select private.tell_tasks_due_soon()') $$, 'there: every 15 minutes');
select set_config('app.environment', '', true) as _ \g /dev/null

-- ======== decisions ========
select is(pg_temp.act(4, format($q$ insert into public.decisions (id, title, owner_id, decider_id, required_by) values (%L, 'NT studio rent', %L, %L, '2027-03-05') $q$,
  pg_temp.k(2), pg_temp.p(4), pg_temp.p(2))), 'ok 1', 'the Operations Head raises a decision');
select is(pg_temp.told(), '02 decision_needed review A decision for you: NT studio rent | Dev T. needs it by Fri 5 Mar. | /decisions/' || pg_temp.k(2), 'the Business Head is told');
select is(pg_temp.act(2, format('update public.decisions set decider_id = %L where id = %L', pg_temp.p(1), pg_temp.k(2))), 'ok 1', 'who hands it to the Founder');
select ok(pg_temp.told() like '01 decision_needed review A decision for you: NT studio rent%', 'the Founder is told');
select is(pg_temp.act(1, format($q$ update public.decisions set status = 'decided', decision = 'Yes' where id = %L $q$, pg_temp.k(2))) || pg_temp.told(), 'ok 1-', 'decided: no message of this kind');
select is(pg_temp.act(2, format($q$ insert into public.decisions (title, owner_id, decider_id, required_by) values ('NT own', %L, %L, '2027-03-05') $q$, pg_temp.p(2), pg_temp.p(2))) || pg_temp.told(),
  'ok 1-', 'one''s own decision: no message');

-- ======== who may call it ========
select is((select count(*)::int from unnest('{anon,authenticated,service_role}'::text[]) r, unnest(array['private.tell_about_tasks(text, uuid, uuid[], uuid, text)',
    'private.tell_tasks_due_soon(timestamptz)', 'private.schedule_due_soon_job(boolean)', 'private.quiet_change()', 'private.work_tasks_tell()', 'private.work_decisions_tell()']) f
  where has_function_privilege(r, f, 'execute')) + (select count(*)::int from unnest('{anon,authenticated,service_role}'::text[]) r where has_table_privilege(r, 'private.task_reminders', 'select')),
  0, 'nobody but the database');

select * from finish();
rollback;

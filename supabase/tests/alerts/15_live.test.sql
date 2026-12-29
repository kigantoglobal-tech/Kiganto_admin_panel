-- P5 live (Q-49): the job that raises alerts within seconds of a write and tells open pages to read again
-- (52_live). Fictional rows, rolled back. What a hint leaves in realtime.messages needs the Realtime service's
-- functions and is skipped without them.
begin;
select plan(55);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.joins(n int, topic text) returns boolean language plpgsql as $$
declare
  v boolean;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  v := public.can_join_live_topic(topic);
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
-- The job, some seconds after the start of this file.
create temp table answer (n serial, j jsonb) on commit drop;
create function pg_temp.tick(p_seconds numeric) returns jsonb language sql volatile as $$
  insert into answer (j) select private.live_tick(now() + make_interval(secs => p_seconds)) returning j $$;
create function pg_temp.list(j jsonb) returns text language sql immutable as $$
  select coalesce(string_agg(x, ' ' order by x collate "C"), '') from jsonb_array_elements_text(j) x $$;

-- ================================================================ A. the one list against the text of the rules
-- From each rule through the functions it calls to the tables they read. Not followed: who somebody is and may see, names,
-- the working calendar, the settings and ladders of rules. What they read changes rarely, or not the rule's answer.
-- Who may check a task (private.tasks_without_checker, checker_of_task): a change of people writes the checker into the task itself.
create temp table fn on commit drop as
  select (n.nspname || '.' || p.proname)::text collate "C" as f, regexp_replace(p.prosrc, '--[^\n]*', '', 'g') as src
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'alerts', 'private', 'work', 'threads', 'access', 'setup', 'deliverables', 'tasks', 'kpi')
  union all
  select (n.nspname || '.' || c.relname)::text collate "C", pg_get_viewdef(c.oid)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'v' and n.nspname in ('public', 'private');
create temp table edge on commit drop as
  select distinct fn.f, (m[1] || '.' || m[2])::text collate "C" as t
  from fn, regexp_matches(fn.src, '\m(public|alerts|private|work|threads|access|setup|deliverables|tasks|kpi)\.([a-z_0-9]+)', 'g') m;
create index on edge (f);
create temp table reads on commit drop as
with recursive skip (f) as (select unnest('{private.tasks_without_checker,private.checker_of_task,threads.person_sees,threads.record_readers,setup.holder,setup.working_days_before,setup.request_label,alerts.name_of,alerts.lead_of,alerts.brand_lead,access.approver_of,alerts.num,alerts.txt,alerts.rule_severity,alerts.sales_owner,alerts.billing_owner,alerts.social_owner,alerts.ads_owner,alerts.handoff_owner,alerts.step_due,alerts.ladder,alerts.is_open,alerts.people_due,alerts.source_stale,work.time_zone,work.add_working_hours,work.is_working_day,work.day_hours,work.local_date,work.daily_update_due,work.weekly_summary_due,work.panel_opened_on,work.in_panel_on,work.page_time,work.page_day}'::text[]) collate "C"),
w (code, f) as (
  select r.code collate "C", ('alerts.rule_' || r.code) collate "C" from alerts.rules() r
  union
  select w.code, e.t from w join edge e on e.f = w.f
  where exists (select 1 from fn where fn.f = e.t) and e.t not in (select f from skip) and e.t <> w.f)
select distinct w.code, split_part(e.t, '.', 2) as tbl
from w join edge e on e.f = w.f
join pg_class c on c.relname = split_part(e.t, '.', 2) and c.relnamespace = split_part(e.t, '.', 1)::regnamespace and c.relkind = 'r';

select cmp_ok((select count(distinct code)::int from reads), '=', (select count(*)::int from alerts.rules()), 'the text of every rule was read');
select is((select coalesce(string_agg(r.code || ' reads ' || r.tbl, ', ' order by r.code, r.tbl), '') from reads r
           where not exists (select 1 from alerts.rule_tables() t where t.code = r.code and t.tbl = r.tbl)
             and not exists (select 1 from alerts.rule_tables_by_time() b where b.tbl = r.tbl)), '',
  'every table a rule reads starts the rule (alerts.rule_tables), or stands with a reason in alerts.rule_tables_by_time');
select is((select coalesce(string_agg(t.code || ' does not read ' || t.tbl, ', ' order by t.code, t.tbl), '') from alerts.rule_tables() t
           where t.tbl <> 'alert_rules' and not exists (select 1 from reads r where r.code = t.code and r.tbl = t.tbl)), '',
  'and nothing starts a rule that does not read it');
select is((select coalesce(string_agg(r.code, ', ' order by r.code), '') from alerts.rules() r
           where not exists (select 1 from alerts.rule_tables() t where t.code = r.code and t.tbl <> 'alert_rules')), '',
  'no rule waits for the clock alone');
select is((select coalesce(string_agg(x.t, ', ' order by x.t), '')
           from (select tbl as t from alerts.rule_tables() union select unnest(tables) from private.live_pages()) x
           where not exists (select 1 from pg_trigger g where g.tgrelid = to_regclass('public.' || x.t) and g.tgname = 'zz_live_mark'
                               and g.tgtype = 28 and g.tgenabled = 'O' and g.tgfoid = 'private.live_mark()'::regprocedure)), '',
  'each of these tables has the mark: after insert, update or delete, once for a statement');
select is((select count(*)::int from pg_trigger g where g.tgname = 'zz_live_mark'),
  (select count(*)::int from (select tbl from alerts.rule_tables() union select unnest(tables) from private.live_pages()) x), 'and no other table');

-- ================================================================ B. the mark
delete from private.live_marks;
select set_config('kiganto.live_marked', '', true);
update public.tasks set updated_at = updated_at;
update public.tasks set updated_at = updated_at where false;
insert into public.tasks (title, department_id, assignee_id, assigned_by, due_at)
select 'T15 task ' || g, (select department_id from public.people where id = pg_temp.p(10)), pg_temp.p(10), pg_temp.p(9), now() + interval '10 days' from generate_series(1, 300) g;
select is((select string_agg(tbl, ' ') from private.live_marks where tbl = 'tasks'), 'tasks', 'three statements on 300 tasks and more: one mark in a transaction');
select is((select string_agg(column_name::text, ' ' order by ordinal_position) from information_schema.columns
           where table_schema = 'private' and table_name = 'live_marks'), 'id tbl at', 'a mark says the table and the time: no record, no person');
select ok((select relpersistence = 'u' and relrowsecurity from pg_class where oid = 'private.live_marks'::regclass), 'the marks are not logged, and closed');
-- Whatever is wrong with the marks, the write goes through.
select set_config('kiganto.live_marked', '', true);
alter table private.live_marks rename to live_marks_gone;
select lives_ok($$ insert into public.blockers (task_id, impact, raised_by) select id, 'T15', 'a0000000-0000-4000-8000-000000000010' from public.tasks where title = 'T15 task 1' $$,
  'the marks cannot be written: the blocker is saved all the same');
alter table private.live_marks_gone rename to live_marks;

-- ================================================================ C. alerts
select pg_temp.tick(0) is not null as first_run \gset
update private.live_rules set marked_at = null;
insert into public.client_issues (id, brand_id, raised_on, summary, severity)
values ('77150000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', now(), 'T15 the client is angry', 'critical');
create function pg_temp.issue() returns text language sql stable as $$
  select coalesce(string_agg(rule_code || ' ' || state, ', ' order by first_seen_at, id), '') from public.alerts where record_id = '77150000-0000-4000-8000-000000000001' $$;
select is(pg_temp.issue(), '', 'before the job runs there is no alert');
select is(pg_temp.list(pg_temp.tick(6) -> 'rules'), 'client_issue_raised client_issue_sla', 'a new client issue starts the two rules that read issues, and only those');
select is(pg_temp.issue(), 'client_issue_raised open', 'the alert is there with the next run of the job');
select is((select count(*)::int from public.notifications n join public.alerts a on a.id = n.alert_id
           where a.record_id = '77150000-0000-4000-8000-000000000001' and n.recipient_id = pg_temp.p(1)), 1, 'and the message for the bell of the Founder');
select is(pg_temp.list(pg_temp.tick(12) -> 'rules'), '', 'nothing changed: nothing runs');
update public.client_issues set channel = 'email' where id = '77150000-0000-4000-8000-000000000001';
select is((pg_temp.tick(18) ->> 'alerts')::int, 0, 'a change that does not matter raises nothing');
select alerts.run('15m', now() + interval '20 seconds') is not null as regular_run \gset
select is(pg_temp.issue(), 'client_issue_raised open', 'the regular run beside it raises no second one');
update public.client_issues set status = 'responded', responded_at = now() where id = '77150000-0000-4000-8000-000000000001';
select is((pg_temp.tick(24) ->> 'alerts')::int, 1, 'the client was answered');
select is(pg_temp.issue(), 'client_issue_raised auto_resolved', 'and the alert closes as fast as it came');

-- A rule rests as long as it needs.
update private.live_rules set took_ms = 2000 where code = 'task_overdue';
update public.tasks set due_at = now() - interval '1 hour' where title = 'T15 task 2';
select ok(not (pg_temp.tick(30) -> 'rules' ? 'task_overdue'), 'a rule that took 2 seconds rests for 40');
select ok((select marked_at is not null from private.live_rules where code = 'task_overdue'), 'and is not forgotten');
select ok(pg_temp.tick(130) -> 'rules' ? 'task_overdue', 'then it runs');
select is((select count(*)::int from public.alerts a join public.tasks t on t.id = a.record_id where t.title = 'T15 task 2' and a.rule_code = 'task_overdue' and a.state = 'open'), 1,
  'the late task has its alert');

-- One that fails.
create or replace function alerts.rule_blocker_unowned(p_now timestamptz default now()) returns setof alerts.hit language plpgsql as $$ begin perform 1 / 0; end $$;
update public.blockers set impact = 'T15 again' where impact = 'T15';
update public.tasks set due_at = now() - interval '1 hour' where title = 'T15 task 3';
select ok((select j -> 'rules' ?& '{blocker_unowned,task_overdue}' from pg_temp.tick(300) j), 'a rule that fails: the other rules of the same go run');
select is((select count(*)::int from public.alerts a join public.tasks t on t.id = a.record_id where t.title = 'T15 task 3' and a.rule_code = 'task_overdue'), 1, 'and raise');
select ok((select marked_at is null from private.live_rules where code = 'blocker_unowned'), 'the one that failed waits for the next change or the regular run, and is not tried for ever');

-- A file is being loaded.
insert into public.imports (id, sheet, file_name, status, rows_total, rows_ok, applied_at) values
  ('15150000-0000-4000-8000-000000000001', 'tasks', 't15.csv', 'applied', 300, 300, now() + interval '395 seconds');
update public.tasks set due_at = now() - interval '1 hour' where title = 'T15 task 4';
select is(pg_temp.list(pg_temp.tick(400) -> 'rules'), '', 'while a file of 300 rows was loaded just now, the rules wait');
update public.imports set rows_ok = 5 where id = '15150000-0000-4000-8000-000000000001';
select ok(pg_temp.tick(406) -> 'rules' ? 'task_overdue', 'a few rows, as a sheet sends them, wait for nothing');
update public.imports set rows_ok = 300, applied_at = now() + interval '1100 seconds' where id = '15150000-0000-4000-8000-000000000001';
update public.tasks set due_at = now() - interval '1 hour' where title = 'T15 task 5';
update private.live_marks set at = now() + interval '450 seconds';
select ok(pg_temp.tick(1100) -> 'rules' ? 'task_overdue', 'and after 10 minutes of files they run anyway');

-- The engine beside it.
select is((select extract(epoch from last_seen_at - now())::int from public.alerts a join public.tasks t on t.id = a.record_id where t.title = 'T15 task 5'), 1100, 'an alert is stamped when it is raised');
select alerts.run('all', now() + interval '1200 seconds', 'task_overdue') is not null as again \gset
select is((select extract(epoch from last_seen_at - now())::int from public.alerts a join public.tasks t on t.id = a.record_id where t.title = 'T15 task 5'), 1100, 'not again within 10 minutes');
select alerts.run('all', now() + interval '2000 seconds', 'task_overdue') is not null as later \gset
select is((select extract(epoch from last_seen_at - now())::int from public.alerts a join public.tasks t on t.id = a.record_id where t.title = 'T15 task 5'), 2000, 'after that, yes');

-- ================================================================ D. pages
update private.live_sent set marked_at = null, sent_at = null;
delete from private.live_marks;
select set_config('kiganto.live_marked', '', true);
update public.handoffs set updated_at = updated_at;
select is(pg_temp.list(pg_temp.tick(3000) -> 'pages'), 'handoffs home overview', 'a changed handoff: its page and the overviews are told');
update public.handoffs set updated_at = updated_at;
select is(pg_temp.list(pg_temp.tick(3005) -> 'pages'), 'overview', '5 seconds later: the overview of the heads again, the others wait');
select is(pg_temp.list(pg_temp.tick(3015) -> 'pages'), 'handoffs home', 'and are told once their 15 seconds are over, without another change');
select is(pg_temp.list(pg_temp.tick(3040) -> 'pages'), '', 'then it is quiet');
update private.live_sent set sent_today = 1500 where page = 'handoffs';
update public.handoffs set updated_at = updated_at;
select ok(not (pg_temp.tick(3035) -> 'pages' ? 'handoffs'), 'after 1,500 hints in a day a page is told half as often');
select ok(pg_temp.tick(3046) -> 'pages' ? 'handoffs', 'but it is told');
select skip('the Realtime functions are not in this database', 1) where to_regprocedure('realtime.send(jsonb, text, text, boolean)') is null;
select is((select string_agg(distinct (payload - 'id')::text, ' ') from realtime.messages where topic like 'live:%'), '{}', 'a hint is empty')
where to_regprocedure('realtime.send(jsonb, text, text, boolean)') is not null;

-- ================================================================ E. who may listen
select is((select coalesce(string_agg(p.page || ' ' || n, ', ' order by p.page, n), '')
           from private.live_pages() p cross join generate_series(1, 14) n
           where pg_temp.joins(n, 'live:' || p.page) is distinct from ((select x.role from public.people x where x.id = pg_temp.p(n)) = any (p.roles))), '',
  'each of the 14 roles hears of the pages of its menu, and of no other');
select ok(pg_temp.joins(1, 'live:overview') and not pg_temp.joins(10, 'live:overview') and not pg_temp.joins(10, 'live:billing') and not pg_temp.joins(14, 'live:sales'),
  'an employee does not hear of billing or of the overview of the heads, the Portal Admin not of deals');
select ok(not (pg_temp.joins(1, 'live:') or pg_temp.joins(1, 'live:nothing') or pg_temp.joins(1, 'LIVE:tasks') or pg_temp.joins(1, 'live:tasks ')
               or pg_temp.joins(1, 'tasks') or pg_temp.joins(1, null)), 'only the exact names');
select ok(not public.can_join_live_topic('live:tasks'), 'signed out: nothing');
update public.people set employment_status = 'exited' where id = pg_temp.p(10);
select ok(not pg_temp.joins(10, 'live:tasks'), 'somebody who left: nothing');
select is((select string_agg(cmd || ' ' || roles::text, ', ') from pg_policies where schemaname = 'realtime' and tablename = 'messages'
           and coalesce(qual, '') || coalesce(with_check, '') ~ 'can_join_live_topic'), 'SELECT {authenticated}', 'one policy, to receive');
select ok(not public.can_use_realtime_topic('live:tasks'), 'and the policy that lets a browser send refuses these topics');
select is((select coalesce(string_agg(p.page || ' ' || t, ', '), '') from private.live_pages() p cross join unnest(p.tables) t
           where t in ('hr_requests', 'performance_reviews', 'people_private', 'people_costs', 'person_scores', 'threads', 'thread_messages')), '',
  'no page tells of requests to HR, reviews, private details, costs or remarks');

-- ================================================================ F. a message that cannot wait
select is((select count(*)::int from answer where (j ->> 'dispatch')::boolean), 0, 'without the addresses in Vault nothing is called');
select vault.create_secret('https://fixture.functions.test/functions/v1', 'kiganto_functions_url') is not null as url \gset
select vault.create_secret('fixture-cron-secret-xxxxxxxxxxxxxxxxxxxx', 'kiganto_cron_secret') is not null as secret \gset
update public.notifications set push_state = 'skipped';
update private.live_state set dispatch_at = null;
select is(pg_temp.tick(4000) ->> 'dispatch', 'false', 'no new message: dispatch waits for its minute');
insert into public.notifications (recipient_id, kind, reason, title, link_path, priority, created_at)
values (pg_temp.p(1), 'alert_raised', 'owner', 'T15', '/', 'critical', now() + interval '4001 seconds');
select is(pg_temp.tick(4002) ->> 'dispatch', 'true', 'a critical one: dispatch is called at once');
select is((select count(*)::int from net.http_request_queue where url = 'https://fixture.functions.test/functions/v1/dispatch'), 1, 'one request');
select is(pg_temp.tick(4007) ->> 'dispatch', 'false', 'not again within 10 seconds');

-- ================================================================ G. the jobs, and who may start them
select throws_ok($$ select private.schedule_live_jobs() $$, '55000', null, 'not on this database');
select set_config('app.environment', 'staging', true) is not null as staging \gset
select private.schedule_live_jobs();
select results_eq($$ select jobname::text, schedule::text, command::text from cron.job where jobname in ('kiganto-live', 'kiganto-job-history') order by 1 $$,
  $$ values ('kiganto-job-history', '50 22 * * *', 'set client_min_messages = error; set statement_timeout = ''15min''; select private.remove_old_job_runs()'), ('kiganto-live', '5 seconds', 'set client_min_messages = error; set statement_timeout = ''15min''; select private.live_tick()') $$,
  'staging and production: the job every 5 seconds, and its history cleared at night');
select is_empty($$ select p.oid::regprocedure::text || ' ' || r from pg_proc p cross join unnest('{anon,authenticated,service_role}'::text[]) r
                   where (p.pronamespace = 'private'::regnamespace and p.proname ~ '^(live_|remove_old_job_runs|schedule_live)' or p.oid in ('alerts.rule_tables()'::regprocedure, 'alerts.rule_tables_by_time()'::regprocedure))
                     and has_function_privilege(r, p.oid, 'EXECUTE') $$, 'nobody signed in starts, reads or schedules any of it');

select * from finish();
rollback;

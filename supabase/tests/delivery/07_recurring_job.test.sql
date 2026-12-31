-- P5 loose ends C: recurring work has its job (20261226240000_14l_recurring_cron), and nothing that ends by a date needs
-- one: grants, covers and push subscriptions are read with their date everywhere. Fictional rows, rolled back.
begin;
select plan(9);

select throws_ok($$ select private.schedule_recurring_job() $$, '55000', null, 'scheduling is refused outside staging and production');
select lives_ok($$ select private.schedule_recurring_job(true) $$, 'the quiet call of the migration does nothing there');
select is((select count(*)::int from cron.job where jobname = 'kiganto-tasks-recurring'), 0, 'and schedules nothing');
select set_config('app.environment', 'staging', true);
-- Started by hand from the runbook before this migration: replaced, not doubled.
select cron.schedule('kiganto-tasks-recurring', '0 1 * * *', 'select tasks.create_recurring()');
select private.schedule_recurring_job();
select private.schedule_recurring_job();
select results_eq($$ select jobname::text, schedule::text, command::text, active, username::text from cron.job where command like '%create_recurring%' $$,
  $$ values ('kiganto-tasks-recurring', '45 18 * * *', 'set client_min_messages = error; set statement_timeout = ''15min''; select tasks.create_recurring()', true, 'postgres') $$,
  'staging: one job, 18:45 UTC = 00:15 India time, also when it was started by hand before');
select is_empty($$ select r from unnest('{anon,authenticated,service_role}'::text[]) r
  where has_function_privilege(r, 'private.schedule_recurring_job(boolean)', 'execute') $$, 'only the owner schedules');
-- The runbook puts every job back with one loop over the functions of this shape, so each job belongs to one of them.
select is_empty($$ select p.proname from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname like 'schedule\_%'
  and p.proname !~ '^schedule_.+_jobs?$' $$, 'every function that schedules is found by the runbook');

-- What the job does the night it runs.
insert into public.task_templates (id, name, department_id, items, recurrence)
select 'c5000000-0000-4000-8000-000000000001', 'LC recurring', d.id, '[{"title": "LC weekly check"}]', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU'
from public.departments d where d.code = 'social_media';
create temp table first_run as select tasks.create_recurring() as n;
select is((select count(*)::int from public.tasks where template_id = 'c5000000-0000-4000-8000-000000000001'), 8,
  'the command makes the tasks of today and the 7 days after it');
select is(tasks.create_recurring(), 0, 'run again: nothing twice');

-- docs/02 named a job "housekeeping" that would end these. Every function and view that reads one of the three tables also
-- looks at the date that ends it, so nothing stays behind when nobody cleans up.
select is_empty($$
  with body as (
    select n.nspname || '.' || p.proname as name, regexp_replace(p.prosrc, '--[^\n]*', '', 'g') as src
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema', 'extensions', 'cron', 'net', 'auth', 'storage', 'realtime', 'vault') and p.prokind = 'f'
    union all
    select schemaname || '.' || viewname, definition from pg_views where schemaname in ('public', 'private')
  )
  select b.name, t.tbl from body b
  cross join (values ('access_grants', 'expires_at'), ('delegations', 'ends_on'), ('push_subscriptions', 'expired_at')) t(tbl, ends)
  where b.src ~ ('(from|join) (public\.)?' || t.tbl || '\M') and b.src !~ (t.ends || '|delegated_to_me')  -- which asks for the date
$$, 'access grants, covers and push subscriptions: whoever reads one reads the date that ends it');
select * from finish();
rollback;

-- P5-GLUE: hosted Supabase stops a statement of postgres after 2 minutes, so a job that works in the database sets its own
-- limit first (20261228081000_52_job_time_limit). All jobs are scheduled as the runbook does it, and rolled back.
begin;
select plan(5);

select set_config('app.environment', 'staging', true) as _ \g /dev/null
do $$ declare f record; begin
  for f in select p.proname from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname ~ '^schedule_.+_jobs?$'
  loop execute format('select private.%I()', f.proname); end loop;
end $$;

select cmp_ok((select count(*)::int from cron.job where jobname like 'kiganto-%'), '>=', 32, 'every job is there');
select is_empty($$ select jobname::text, command::text from cron.job
  where jobname like 'kiganto-%' and command !~ '^select private\.call_(edge_function|sync_job)\(''[^'']+''\)$'
    and command !~ '^set client_min_messages = error; set statement_timeout = ''15min''; select [^;]+$' $$,
  'a job calls one edge function, or it sets its time limit first, keeps its warnings to the log and does one thing');
select is((select count(*)::int from cron.job where jobname like 'kiganto-%' and command like 'set %'), 20, '20 of them do their work in the database');

-- The commands as they stand, one after the other, as pg_cron sends them.
do $$ begin execute (select command from cron.job where jobname = 'kiganto-contracts-end'); end $$;
select is(current_setting('statement_timeout'), '15min', 'the command sets the limit of its session');
select is(current_setting('client_min_messages'), 'error', 'and says nothing to pg_cron, which would stop starting other jobs');
select * from finish();
rollback;

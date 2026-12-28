-- P5-GLUE (2 of 3): a background job may run for 15 minutes, and a long one does not hold up the others.
--
-- On hosted Supabase the role postgres has no time limit of its own but is stopped by the limit for everybody, 2 minutes
-- (supabase.com/docs/guides/database/postgres/timeouts). kiganto-kpi-compute needs about that long with 200 people. A job that is
-- stopped keeps nothing of what it did.
--
-- pg_cron opens a connection for each run, and Postgres counts the time for each statement of a command apart. So the
-- command itself sets its limit first, and only then does its work. Seen on the image of this version (pg_cron 1.6.4,
-- cron.use_background_workers off): the same limit written at the function (alter function ... set statement_timeout)
-- does not help, because the time of the statement that called it is running already.
--
-- client_min_messages = error: when a command of several statements says something on the way (a warning or notice), pg_cron
-- reads the first result, then waits for the last one and starts NO other job meanwhile (seen here too; Supabase describes it in "pg_cron
-- stalls other scheduled jobs during long-running multi-statement tasks"). One KPI that fails raises a warning, and then no
-- push or email would have gone out until the run was over. The warning is still in the database log.
--
-- Every job that does its work in the database has it. Those that only call an edge function (private.call_edge_function,
-- private.call_sync_job) are done at once. Names, times and rights do not change. A new job writes its command the same
-- way: supabase/tests/delivery/08_job_time_limit.test.sql and scripts/scheduled-jobs.test.mjs look at all of them.
create function pg_temp.patch_glue_job(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception 'P5-GLUE: "%" was not found once in %', p_old, p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;
do $do$
begin
  perform pg_temp.patch_glue_job('private.schedule_kiganto_jobs()',
    '$j$select threads.auto_resolve()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select threads.auto_resolve()$j$');
  perform pg_temp.patch_glue_job('private.schedule_kiganto_jobs()',
    '$j$select count(*) from public.revoke_exited_sessions()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select count(*) from public.revoke_exited_sessions()$j$');
  perform pg_temp.patch_glue_job('private.schedule_kiganto_jobs()',
    '$j$select alerts.run(''15m'')$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select alerts.run(''15m'')$j$');
  perform pg_temp.patch_glue_job('private.schedule_kiganto_jobs()',
    '$j$select alerts.run(''hourly'')$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select alerts.run(''hourly'')$j$');
  perform pg_temp.patch_glue_job('private.schedule_kiganto_jobs()',
    '$j$select alerts.run(''daily'')$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select alerts.run(''daily'')$j$');
  perform pg_temp.patch_glue_job('private.schedule_kiganto_jobs()',
    '$j$select private.send_update_reminders()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select private.send_update_reminders()$j$');
  perform pg_temp.patch_glue_job('private.schedule_kiganto_jobs()',
    '$j$select setup.send_due_welcomes()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select setup.send_due_welcomes()$j$');
  perform pg_temp.patch_glue_job('private.schedule_kpi_job(boolean)',
    '$j$select kpi.compute_all()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select kpi.compute_all()$j$');
  perform pg_temp.patch_glue_job('private.schedule_kpi_late_ads_job(boolean)',
    '$j$select kpi.delivery_late_ads()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select kpi.delivery_late_ads()$j$');
  perform pg_temp.patch_glue_job('private.schedule_client_report_jobs(boolean)',
    '$j$select private.run_client_reports()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select private.run_client_reports()$j$');
  perform pg_temp.patch_glue_job('private.schedule_client_report_jobs(boolean)',
    '$j$select private.monthly_reports_tick()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select private.monthly_reports_tick()$j$');
  perform pg_temp.patch_glue_job('private.schedule_competitor_job(boolean)',
    '$j$select private.open_competitor_snapshots()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select private.open_competitor_snapshots()$j$');
  perform pg_temp.patch_glue_job('private.schedule_contract_jobs(boolean)',
    '$j$select private.end_due_contracts()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select private.end_due_contracts()$j$');
  perform pg_temp.patch_glue_job('private.schedule_deliverables_job(boolean)',
    '$j$select deliverables.open_month()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select deliverables.open_month()$j$');
  perform pg_temp.patch_glue_job('private.schedule_hiring_jobs(boolean)',
    '$j$select private.clear_old_candidates()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select private.clear_old_candidates()$j$');
  perform pg_temp.patch_glue_job('private.schedule_recurring_job(boolean)',
    '$j$select tasks.create_recurring()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select tasks.create_recurring()$j$');
  perform pg_temp.patch_glue_job('private.schedule_retention_jobs(boolean)',
    '$j$select private.remove_old_notifications()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select private.remove_old_notifications()$j$');
  perform pg_temp.patch_glue_job('private.schedule_retention_jobs(boolean)',
    '$j$select private.remove_old_ad_spend()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select private.remove_old_ad_spend()$j$');
  perform pg_temp.patch_glue_job('private.schedule_ask_approvers_job(boolean)',
    '$j$select access.ask_waiting()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select access.ask_waiting()$j$');
  perform pg_temp.patch_glue_job('private.schedule_due_soon_job(boolean)',
    '$j$select private.tell_tasks_due_soon()$j$',
    '$j$set client_min_messages = error; set statement_timeout = ''15min''; select private.tell_tasks_due_soon()$j$');
end $do$;

-- On staging and production each function replaces its own jobs; elsewhere they schedule nothing.
do $do$
begin
  if to_regclass('cron.job') is not null and coalesce(private.environment(), '') in ('staging', 'production') then
    perform private.schedule_kiganto_jobs();
  end if;
end $do$;
select private.schedule_kpi_job(true);
select private.schedule_kpi_late_ads_job(true);
select private.schedule_client_report_jobs(true);
select private.schedule_competitor_job(true);
select private.schedule_contract_jobs(true);
select private.schedule_deliverables_job(true);
select private.schedule_hiring_jobs(true);
select private.schedule_recurring_job(true);
select private.schedule_retention_jobs(true);
select private.schedule_ask_approvers_job(true);
select private.schedule_due_soon_job(true);

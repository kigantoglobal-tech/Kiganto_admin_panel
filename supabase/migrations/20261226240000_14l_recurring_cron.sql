-- P5 loose ends C (1): the job that makes recurring work (docs/02 F8 and "Scheduled jobs"). tasks.create_recurring() was
-- written in P1-T14 and left to a later cron migration that never came, so no recurring task was ever made. Its own
-- function, as every job since P4-T01: private.schedule_kiganto_jobs is not redefined.
-- The name is the one the runbook gives for starting it by hand, so a job started that way is replaced, not doubled.
create function private.schedule_recurring_job(p_quiet boolean default false) returns void
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env not in ('staging', 'production') or to_regclass('cron.job') is null then
    if p_quiet then
      raise notice 'recurring work not scheduled: app.environment is % (only staging or production run it)', v_env;
      return;
    end if;
    raise exception 'the job for recurring work runs only on staging or production (app.environment is %)', v_env using errcode = '55000';
  end if;
  -- 18:45 UTC = 00:15 IST, so the India date is the new day's.
  perform cron.schedule('kiganto-tasks-recurring', '45 18 * * *', $j$select tasks.create_recurring()$j$);
end $$;
comment on function private.schedule_recurring_job(boolean) is
  'P5 loose ends C: schedules the nightly recurring tasks, 00:15 IST (idempotent; staging and production only). postgres only.';
revoke all on function private.schedule_recurring_job(boolean) from public, anon, authenticated, service_role;
select private.schedule_recurring_job(true);

comment on function tasks.create_recurring(date) is
  'P1-T14: the daily recurring-work job (kiganto-tasks-recurring, 00:15 IST): files each active template''s tasks for occurrences in the next 7 days (RRULE DAILY, WEEKLY;BYDAY, MONTHLY;BYMONTHDAY), due by working days (work.*), to the department''s Team Lead, once per template, period and item (the task id), at most 50 items per template, each template in its own exception block.';

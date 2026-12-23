-- P1-T13 after P1-T12: the alert engine's three pg_cron jobs join private.schedule_kiganto_jobs()
-- (P1-T12's 14_cron left "jobs whose functions are not built yet (alerts.run, ...) are added here by
-- the tasks that build them"; P1-T13 merged with alerts.run). Same rules as 14_cron: the jobs are
-- scheduled only when app.environment is staging or production; locally and in CI nothing is scheduled.
-- The function body is 14_cron's, with the three alert jobs added before the count.

create or replace function private.schedule_kiganto_jobs()
  returns int
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env not in ('staging', 'production') then
    raise exception 'kiganto cron jobs run only on staging or production (app.environment is %)', v_env
      using errcode = '55000';
  end if;
  perform cron.schedule('kiganto-dispatch', '* * * * *', $j$select private.call_edge_function('dispatch')$j$);
  -- Every 15 minutes: the digest goes out at each person's digest time (default 09:00 IST, Q-40).
  perform cron.schedule('kiganto-digest', '*/15 * * * *', $j$select private.call_edge_function('digest')$j$);
  -- Hourly (docs/02): done-check remarks with no answer for 3 working days resolve (P1-T09).
  perform cron.schedule('kiganto-threads-auto-resolve', '7 * * * *', $j$select threads.auto_resolve()$j$);
  -- Hourly at :02 IST: ends the sessions of people who exited or whose exit_on passed at IST midnight
  -- (P1-T06 decision 5; P1-T06 security: the sweep frequency is this cron's).
  perform cron.schedule('kiganto-revoke-exited-sessions', '32 * * * *',
                        $j$select count(*) from public.revoke_exited_sessions()$j$);
  -- The alert engine (P1-T13, docs/03 §5): alerts.run(schedule) as the owner; nothing leaves the
  -- database, so no Vault secret is needed. pg_cron is UTC: 02:30, 03:30, 04:30 UTC = 08:00 to 10:00 IST.
  perform cron.schedule('kiganto-alerts-15m', '*/15 * * * *', $j$select alerts.run('15m')$j$);
  perform cron.schedule('kiganto-alerts-hourly', '5 * * * *', $j$select alerts.run('hourly')$j$);
  perform cron.schedule('kiganto-alerts-daily', '30 2,3,4 * * *', $j$select alerts.run('daily')$j$);
  return (select count(*)::int from cron.job where jobname like 'kiganto-%');
end $$;
comment on function private.schedule_kiganto_jobs() is
  'Schedules the kiganto-* pg_cron jobs (idempotent). Refuses unless app.environment is staging or production (a guard, not a boundary). postgres only.';
revoke all on function private.schedule_kiganto_jobs() from public, anon, authenticated, service_role;

-- Schedule now on staging or production; elsewhere nothing (14_cron already removed any kiganto-* job).
do $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env in ('staging', 'production') then
    perform private.schedule_kiganto_jobs();
  else
    -- A stack that ran the first version of this migration had the jobs: take them away again.
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname like 'kiganto-%';
    raise notice 'kiganto cron jobs not scheduled: app.environment is % (only staging or production run them). On staging: select private.schedule_kiganto_jobs();', v_env;
  end if;
end $$;

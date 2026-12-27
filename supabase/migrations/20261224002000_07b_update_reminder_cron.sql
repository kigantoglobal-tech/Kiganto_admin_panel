-- P1-T15 round 2: the daily update reminder (docs/02 F10: "The cut-off is 19:00 IST (Q-11) with a
-- reminder at 18:00") joins private.schedule_kiganto_jobs() as its eighth job.
--
-- The function body is P1-T13's 14c (20261224001000_14c_alerts_cron.sql, on p1-cron), which is P1-T12's
-- 14_cron body plus the three alert runs; this adds kiganto-daily-update-reminder before the count. The
-- same rules hold: jobs are scheduled only when app.environment is staging or production; locally and in
-- CI nothing is scheduled.
--
-- kiganto-daily-update-reminder runs private.send_update_reminders() (07_updates section H) every 15
-- minutes from 10:00 to 13:45 UTC (15:30 to 19:15 IST), the hours around the reminder and the cut-off.
-- The function itself decides, from settings.daily_update_reminder and settings.daily_update_cutoff (the
-- one source for those times), whether it is time to send, and sends at most one reminder per person
-- per day. So the default 18:00 reminder goes out on the 12:30 UTC run, and a reminder time moved within
-- 15:30 to 19:00 IST needs no change here. Nothing leaves the database (in-app notifications; email and
-- push follow the kind's rules in the dispatcher), so no Vault secret is needed.
--
-- On a tree without pg_cron (a branch that predates P1-T12's 14_cron), the function is still created
-- (plpgsql resolves cron.* only when it runs) and the block below does nothing.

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
  -- The daily update reminder (P1-T15, docs/02 F10): every 15 minutes, 10:00 to 13:45 UTC (15:30 to
  -- 19:15 IST); the function sends once per person per day between settings.daily_update_reminder
  -- (18:00 IST) and the cut-off (19:00 IST).
  perform cron.schedule('kiganto-daily-update-reminder', '*/15 10-13 * * *',
                        $j$select private.send_update_reminders()$j$);
  return (select count(*)::int from cron.job where jobname like 'kiganto-%');
end $$;
comment on function private.schedule_kiganto_jobs() is
  'Schedules the kiganto-* pg_cron jobs (idempotent). Refuses unless app.environment is staging or production (a guard, not a boundary). postgres only.';
revoke all on function private.schedule_kiganto_jobs() from public, anon, authenticated, service_role;

-- Schedule now on staging or production; elsewhere nothing (14_cron and 14c already removed any
-- kiganto-* job there).
do $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron is not installed here: kiganto cron jobs not scheduled';
  elsif v_env in ('staging', 'production') then
    perform private.schedule_kiganto_jobs();
  else
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname like 'kiganto-%';
    raise notice 'kiganto cron jobs not scheduled: app.environment is % (only staging or production run them). On staging: select private.schedule_kiganto_jobs();', v_env;
  end if;
end $$;

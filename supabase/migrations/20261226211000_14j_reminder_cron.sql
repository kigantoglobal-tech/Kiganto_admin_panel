-- P4-T11 round 2 (review M-1): the daily update reminder can go out at any time of the day.
--
-- /admin/settings lets the Founder and the Business Head choose the reminder time. The job ran only from 15:30 to 19:15
-- IST, so a reminder at 19:30 for a cut-off at 20:30 was saved and never sent. It now runs every quarter of an hour all
-- day. private.send_update_reminders (07_updates, 06_triggers_people) is not changed: it does nothing outside the time
-- between the reminder and the cut-off, and reminds each person once a day at most.
--
-- private.schedule_kiganto_jobs belongs to every module, so only its two lines are changed where they stand.
do $$
declare
  v_def text := replace(pg_get_functiondef('private.schedule_kiganto_jobs()'::regprocedure), chr(13), '');
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
  v_old text;
  v_new text;
begin
  for v_old, v_new in values
    ('cron.schedule(''kiganto-daily-update-reminder'', ''*/15 10-13 * * *'',', 'cron.schedule(''kiganto-daily-update-reminder'', ''*/15 * * * *'','),
    (E'every 15 minutes, 10:00 to 13:45 UTC (15:30 to\n  -- 19:15 IST); the function sends', E'every 15 minutes, all day;\n  -- the function sends')
  loop
    if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
      raise exception 'P4-T11: "%" was not found once in private.schedule_kiganto_jobs', v_old;
    end if;
    v_def := replace(v_def, v_old, v_new);
  end loop;
  execute v_def;

  if to_regclass('cron.job') is null then
    raise notice 'pg_cron is not installed here: the reminder job is not scheduled';
  elsif v_env in ('staging', 'production') then
    perform private.schedule_kiganto_jobs();
  else
    raise notice 'the reminder job is not scheduled: app.environment is % (only staging or production run it)', v_env;
  end if;
end $$;

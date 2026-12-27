-- P2-T08 (3 of 3): pg_cron calls the edge function sync-calendar every 15 minutes (docs/08).
--
-- Two functions are taken over whole, each with one addition:
--   private.call_edge_function      (07_cron_signature) also accepts the name 'sync-calendar';
--   private.schedule_kiganto_jobs   (P1-T20 06_triggers_people) schedules kiganto-sync-calendar.
-- MERGE NOTE: another later-phase branch that adds a job or a function redefines the same two. The one that
-- sorts last wins, so it must carry every branch's line; supabase/tests/delivery/01_cron.test.sql pins the list.

create or replace function private.call_edge_function(p_name text) returns bigint
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_url text;
  v_secret text;
  v_t bigint;
begin
  if p_name is null or p_name not in ('dispatch', 'digest', 'sync-calendar') then
    raise exception 'call_edge_function: % is not a scheduled edge function', coalesce(p_name, 'null')
      using errcode = '22023';
  end if;
  select ds.decrypted_secret into v_url from vault.decrypted_secrets ds where ds.name = 'kiganto_functions_url';
  select ds.decrypted_secret into v_secret from vault.decrypted_secrets ds where ds.name = 'kiganto_cron_secret';
  -- https only (security L-5).
  if coalesce(v_url, '') !~ '^https://[^[:space:]/]+' or length(coalesce(v_secret, '')) < 32 then
    raise notice 'call_edge_function(%): Vault secrets kiganto_functions_url (https) and kiganto_cron_secret (32+ characters) are not set; nothing sent', p_name;
    return null;
  end if;
  v_t := floor(extract(epoch from clock_timestamp()))::bigint;
  return net.http_post(
    url := rtrim(v_url, '/') || '/' || p_name,
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-signature', private.cron_signature(v_secret, v_t, p_name)),
    timeout_milliseconds := 60000);
end $$;
comment on function private.call_edge_function(text) is
  'P1-T12, P1-T07: pg_net POST to a scheduled edge function (dispatch, digest, sync-calendar), signed with x-cron-signature (t, HMAC-SHA256 of t and the function name with kiganto_cron_secret; the secret is never sent). URL and secret from Vault (kiganto_functions_url, kiganto_cron_secret). Owner only (pg_cron).';
revoke all on function private.call_edge_function(text) from public, anon, authenticated, service_role;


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
  -- The welcome (P1-T20, docs/02 F27): 09:00 IST daily, to joiners whose joining date is at most 1
  -- working day away. In-app; the email goes through dispatch.
  perform cron.schedule('kiganto-setup-welcome', '30 3 * * *', $j$select setup.send_due_welcomes()$j$);
  -- Google Calendar (P2-T08, docs/08): send changed meetings, read answers and busy times. A meeting saved
  -- while Google is connected also asks for a run at once (private.meetings_after).
  perform cron.schedule('kiganto-sync-calendar', '*/15 * * * *', $j$select private.call_edge_function('sync-calendar')$j$);
  return (select count(*)::int from cron.job where jobname like 'kiganto-%');
end $$;
comment on function private.schedule_kiganto_jobs() is
  'Schedules the kiganto-* pg_cron jobs (idempotent). Refuses unless app.environment is staging or production (a guard, not a boundary). postgres only.';
revoke all on function private.schedule_kiganto_jobs() from public, anon, authenticated, service_role;

do $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron is not installed here: kiganto cron jobs not scheduled';
  elsif v_env in ('staging', 'production') then
    perform private.schedule_kiganto_jobs();
  else
    raise notice 'kiganto cron jobs not scheduled: app.environment is % (only staging or production run them). On staging: select private.schedule_kiganto_jobs();', v_env;
  end if;
end $$;

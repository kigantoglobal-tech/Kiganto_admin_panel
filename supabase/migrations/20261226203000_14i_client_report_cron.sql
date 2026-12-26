-- P3-T09 (4 of 4): pg_cron for the client reports. private.call_edge_function and private.schedule_kiganto_jobs are not
-- redefined: each names its functions and jobs, so every branch that adds one would have to carry the others' lines.
--
--   kiganto-client-reports     every 5 minutes: private.run_client_reports(). The database decides what is due
--                              (settings.client_daily_report_time); the edge function is called only when a message waits.
--   kiganto-monthly-reports    00:41 UTC = 06:11 IST, daily: private.monthly_reports_tick()
create function private.run_client_reports() returns bigint
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_url text;
  v_secret text;
  v_t bigint;
begin
  if private.client_reports_tick() = 0 then
    return null;
  end if;
  select ds.decrypted_secret into v_url from vault.decrypted_secrets ds where ds.name = 'kiganto_functions_url';
  select ds.decrypted_secret into v_secret from vault.decrypted_secrets ds where ds.name = 'kiganto_cron_secret';
  if coalesce(v_url, '') !~ '^https://[^[:space:]/]+' or length(coalesce(v_secret, '')) < 32 then
    raise notice 'run_client_reports: Vault secrets kiganto_functions_url (https) and kiganto_cron_secret (32+ characters) are not set; nothing sent';
    return null;
  end if;
  v_t := floor(extract(epoch from clock_timestamp()))::bigint;
  return net.http_post(
    url := rtrim(v_url, '/') || '/daily-client-report',
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-signature', private.cron_signature(v_secret, v_t, 'daily-client-report')),
    timeout_milliseconds := 60000);
end $$;
comment on function private.run_client_reports() is
  'P3-T09: private.client_reports_tick(), then, when a message waits, a pg_net POST to the edge function daily-client-report, signed as private.call_edge_function (P1-T07). Owner only (pg_cron).';

create function private.schedule_client_report_jobs(p_quiet boolean default false) returns int
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
begin
  if v_env not in ('staging', 'production') or to_regclass('cron.job') is null then
    if p_quiet then
      raise notice 'client report jobs not scheduled: app.environment is % (only staging or production run them)', v_env;
      return 0;
    end if;
    raise exception 'client report jobs run only on staging or production (app.environment is %)', v_env using errcode = '55000';
  end if;
  perform cron.schedule('kiganto-client-reports', '3-59/5 * * * *', $j$select private.run_client_reports()$j$);
  perform cron.schedule('kiganto-monthly-reports', '41 0 * * *', $j$select private.monthly_reports_tick()$j$);
  return 2;
end $$;
comment on function private.schedule_client_report_jobs(boolean) is
  'P3-T09: schedules kiganto-client-reports and kiganto-monthly-reports (idempotent; staging and production only). postgres only.';

revoke all on function private.run_client_reports(), private.schedule_client_report_jobs(boolean)
  from public, anon, authenticated, service_role;

select private.schedule_client_report_jobs(true);

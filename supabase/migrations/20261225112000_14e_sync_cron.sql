-- P3-T01 (3 of 3): pg_cron for the sync jobs of private.sync_jobs().
--
-- private.call_edge_function and private.schedule_kiganto_jobs are left alone: each names its functions and
-- jobs in its body, so every branch that adds one has to redefine it. A connector instead adds its
-- private.sync_registry_<name>() and ends its migration with:  select private.schedule_sync_jobs(true);
create or replace function private.call_sync_job(p_job text) returns bigint
  language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare
  j record;
  v_url text;
  v_secret text;
  v_t bigint;
begin
  select * into j from private.sync_jobs() x where x.job = p_job and x.cron is not null;
  if not found then
    raise exception 'call_sync_job: % is not a scheduled sync job', coalesce(p_job, 'null') using errcode = '22023';
  end if;
  -- Nothing connected: nothing to call.
  if j.token = 'vault' and not exists (select 1 from public.integration_connections c
                                       where c.provider::text = j.provider and private.token_stored(j.provider, c.secret_ref)) then
    return null;
  end if;
  select ds.decrypted_secret into v_url from vault.decrypted_secrets ds where ds.name = 'kiganto_functions_url';
  select ds.decrypted_secret into v_secret from vault.decrypted_secrets ds where ds.name = 'kiganto_cron_secret';
  if coalesce(v_url, '') !~ '^https://[^[:space:]/]+' or length(coalesce(v_secret, '')) < 32 then
    raise notice 'call_sync_job(%): Vault secrets kiganto_functions_url (https) and kiganto_cron_secret (32+ characters) are not set; nothing sent', p_job;
    return null;
  end if;
  v_t := floor(extract(epoch from clock_timestamp()))::bigint;
  return net.http_post(
    url := rtrim(v_url, '/') || '/' || j.function_name,
    body := jsonb_build_object('job', j.job),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-signature', private.cron_signature(v_secret, v_t, j.function_name)),
    timeout_milliseconds := 60000);
end $$;
comment on function private.call_sync_job(text) is
  'P3-T01: pg_net POST {"job": ...} to the edge function of a scheduled sync job, signed as private.call_edge_function (P1-T07). Sends nothing while its provider has no token. Owner only (pg_cron).';

-- Schedules every registered job that has a cron, as kiganto-<job>. Safe to repeat. p_quiet: a migration's
-- call, which does nothing (and says so) where pg_cron jobs do not run.
create or replace function private.schedule_sync_jobs(p_quiet boolean default false) returns int
  language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_env text := coalesce(nullif(current_setting('app.environment', true), ''), 'not set');
  j record;
  n int := 0;
begin
  if v_env not in ('staging', 'production') or to_regclass('cron.job') is null then
    if p_quiet then
      raise notice 'sync jobs not scheduled: app.environment is % (only staging or production run them)', v_env;
      return 0;
    end if;
    raise exception 'sync jobs run only on staging or production (app.environment is %)', v_env using errcode = '55000';
  end if;
  for j in select x.job, x.cron from private.sync_jobs() x where x.cron is not null order by x.job loop
    perform cron.schedule('kiganto-' || replace(j.job, '.', '-'), j.cron, format('select private.call_sync_job(%L)', j.job));
    n := n + 1;
  end loop;
  return n;
end $$;
comment on function private.schedule_sync_jobs(boolean) is
  'P3-T01: schedules the sync jobs of private.sync_jobs() (idempotent; staging and production only). postgres only.';

revoke all on function private.call_sync_job(text), private.schedule_sync_jobs(boolean)
  from public, anon, authenticated, service_role;

select private.schedule_sync_jobs(true);

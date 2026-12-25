-- P3-T01 (1 of 3): the integration framework's database side (docs/08 "Connector contract").
--
--   A. Spec columns (spec/spec.py, G-03): integration_connections.token_expires_at; sync_runs.connection_id,
--      lease_until, rows_failed, targets_total, targets_failed, resume.
--   B. private.guard_integration_connections: what the Portal Admin may type. Health is the system's, and a
--      token pasted where a name belongs is refused before it is stored.
--   C. The registry of sync jobs: private.sync_jobs(), the union of every private.sync_registry_<name>().
--      A connector's migration adds its own function, so no two branches redefine the same one.
--   D. The runner's RPCs (supabase/functions/_shared/runner.ts), service_role only:
--        sync_connections -> sync_start (the lock) -> sync_secret -> sync_progress ... -> sync_finish
--   E. public.integration_health(): what the admin page may know about a token: stored or not.
--
-- The lock: at most one running sync_runs row per connection (a unique index), held on a lease that every
-- page of work extends. A run that dies stops extending it; the next run closes it as failed and goes on
-- from its last saved place.
--
-- Tokens (G-06, G-07): a token is in Supabase Vault under a name that starts with integ_. sync_secret is the
-- only function that returns one: to the service role, for a run that holds the lock. The prefix keeps a
-- connection from naming any other Vault secret (the cron secret, for one). Errors are short codes; a run's
-- error or saved place that contains the token is refused.

-- =====================================================================================================
-- A. Columns (as spec/schema.sql)
-- =====================================================================================================
alter table public.integration_connections
  add column token_expires_at timestamptz;
comment on column public.integration_connections.secret_ref is 'Vault secret name, integ_... (never the secret) [filled by: admin]';
comment on column public.integration_connections.token_expires_at is 'When the token stops working, if it does [filled by: admin]';

alter table public.sync_runs
  add column rows_failed int,
  add column targets_total int,
  add column targets_failed int,
  add column connection_id uuid references public.integration_connections(id),
  add column lease_until timestamptz,
  add column resume jsonb;
comment on column public.sync_runs.rows_failed is 'Read but not usable [filled by: sys]';
comment on column public.sync_runs.targets_total is 'Accounts, pages or sites to read [filled by: sys]';
comment on column public.sync_runs.targets_failed is 'Of those, how many failed [filled by: sys]';
comment on column public.sync_runs.error is 'First error, a short code (never a provider''s text) [filled by: sys]';
comment on column public.sync_runs.connection_id is 'The connection it ran for; one running run each [filled by: sys]';
comment on column public.sync_runs.lease_until is 'A running run past this has died [filled by: sys]';
comment on column public.sync_runs.resume is 'Where the next run goes on (window, target, page); empty when complete [filled by: sys]';

create index on public.sync_runs (connection_id);
create unique index sync_runs_one_running_idx on public.sync_runs (connection_id)
  where status = 'running' and connection_id is not null;
create index sync_runs_job_idx on public.sync_runs (provider, job, started_at desc);
create index sync_runs_started_idx on public.sync_runs (started_at desc);

-- =====================================================================================================
-- B. What the Portal Admin may write on a connection
-- =====================================================================================================
-- Signed-in callers only (the runner and calendar_report write as definer). The messages never repeat the
-- value: it may be a token pasted in the wrong box.
create or replace function private.guard_integration_connections() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.provider is distinct from old.provider then
      raise exception using errcode = '42501', message = 'integration_connections: the provider of a connection never changes';
    end if;
    if (new.status, new.last_ok_at, new.last_error, new.connected_by)
       is distinct from (old.status, old.last_ok_at, old.last_error, old.connected_by) then
      raise exception using errcode = '42501', message = 'integration_connections: status, last success, last error and who connected are set by the system';
    end if;
  end if;
  if new.secret_ref is not null and (tg_op = 'INSERT' or new.secret_ref is distinct from old.secret_ref)
     and new.secret_ref !~ '^integ_[a-z0-9_]{2,50}$' then
    raise exception using errcode = '22023',
      message = 'integration_connections: secret_ref is the name of a Vault secret, integ_ and then small letters, digits or _ (never the token itself)';
  end if;
  if new.account_ref is not null and (tg_op = 'INSERT' or new.account_ref is distinct from old.account_ref)
     and (new.account_ref !~ '^[A-Za-z0-9 ._@+:-]{1,64}$'
          or (new.account_ref !~ '@' and new.account_ref ~ '[A-Za-z0-9_-]{30,}')) then
    raise exception using errcode = '22023',
      message = 'integration_connections: account_ref is an account id or an address, at most 64 characters (never a token)';
  end if;
  if new.scopes is not null and (tg_op = 'INSERT' or new.scopes is distinct from old.scopes)
     and exists (select 1 from unnest(new.scopes) s where s is null or s !~ '^[a-z][a-z0-9_.:/-]{1,99}$') then
    raise exception using errcode = '22023', message = 'integration_connections: a scope is a short permission name in small letters';
  end if;
  if tg_op = 'INSERT' then
    new.status := 'request_sent';
    new.last_ok_at := null;
    new.last_error := null;
    new.connected_by := public.current_person_id();
  elsif new.secret_ref is distinct from old.secret_ref then
    -- Another token, or none: what was known about the old one no longer holds.
    new.status := case when new.secret_ref is null then 'disconnected' else 'request_sent' end::public.connection_status;
    new.last_error := null;
    new.connected_by := public.current_person_id();
    if new.secret_ref is null then
      new.token_expires_at := null;
    end if;
  end if;
  return new;
end $$;
comment on function private.guard_integration_connections() is
  'P3-T01: signed-in writes on integration_connections. Health columns are the system''s; secret_ref is a Vault name (integ_...), and token-like values are refused without being repeated.';
revoke all on function private.guard_integration_connections() from public, anon, authenticated, service_role;
create trigger guard_columns before insert or update on public.integration_connections
  for each row execute function private.guard_integration_connections();

-- =====================================================================================================
-- C. The registry of sync jobs
-- =====================================================================================================
-- One row per job, from every private.sync_registry_<name>() (as alerts.rules() does for rules):
--   job            sync_runs.job, unique, e.g. 'meta.insights.hourly'
--   function_name  the edge function, sync-<name>
--   provider       enum provider
--   cadence        'hourly' (stale after 3 hours) or 'daily' (stale after 30 hours): docs/03 integration_stale
--   cron           pg_cron schedule in UTC; null when something else schedules it
--   token          'vault' (secret_ref) or 'function' (in the edge function's own settings)
create or replace function private.sync_jobs()
  returns table (job text, function_name text, provider text, cadence text, cron text, token text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  f text;
begin
  for f in
    select p.proname::text from pg_catalog.pg_proc p
    where p.pronamespace = 'private'::regnamespace and p.proname like 'sync\_registry\_%' and p.pronargs = 0
    order by p.proname
  loop
    return query execute format(
      'select r.job, r.function_name, r.provider, r.cadence, r.cron, r.token from private.%I() r', f);
  end loop;
end $$;
comment on function private.sync_jobs() is
  'P3-T01: every sync job: the union of the private.sync_registry_<name>() functions (docs/08 "How to add a connector").';

-- Google Calendar (P2-T08) has its own function, schedule and connection handling; it is listed so that
-- integration_stale covers it.
create or replace function private.sync_registry_calendar()
  returns table (job text, function_name text, provider text, cadence text, cron text, token text)
  language sql immutable set search_path = public, pg_temp as $$
  values ('sync-calendar', 'sync-calendar', 'google_calendar', 'hourly', null::text, 'function');
$$;

-- Is there a token under this name? Existence only; the value is not read.
create or replace function private.token_stored(p_ref text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(p_ref ~ '^integ_[a-z0-9_]{2,50}$'
                  and exists (select 1 from vault.secrets s where s.name = p_ref), false);
$$;

-- =====================================================================================================
-- D. The runner's RPCs
-- =====================================================================================================
-- The token of a run that holds its connection's lock, else null.
create or replace function private.run_token(p_run_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select ds.decrypted_secret
  from public.sync_runs r
  join public.integration_connections c on c.id = r.connection_id
  join vault.decrypted_secrets ds on ds.name = c.secret_ref
  where r.id = p_run_id and r.status = 'running' and r.lease_until > now() and private.token_stored(c.secret_ref);
$$;

-- Does this text contain the run's token, or any value of 8 characters or more inside a JSON token?
create or replace function private.shows_token(p_run_id uuid, p_text text) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_token text;
  v_parts text[];
begin
  -- Whether or not the lease still runs, unlike private.run_token.
  select ds.decrypted_secret into v_token
  from public.sync_runs r
  join public.integration_connections c on c.id = r.connection_id
  join vault.decrypted_secrets ds on ds.name = c.secret_ref
  where r.id = p_run_id and private.token_stored(c.secret_ref);
  if p_text is null or v_token is null then
    return false;
  end if;
  v_parts := array[v_token];
  if v_token is json object then
    v_parts := v_parts || array(select e.value from jsonb_each_text(v_token::jsonb) e where length(e.value) >= 8);
  end if;
  return exists (select 1 from unnest(v_parts) x where x <> '' and position(x in p_text) > 0);
end $$;

-- An error as it may be stored: a short code such as http_429 or graph_error.190, else 'unspecified_error'.
create or replace function private.sync_error_code(p_run_id uuid, p_error text) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_error is null then null
    when length(p_error) <= 80 and p_error ~ '^[a-z][a-z0-9_]{0,39}([.:][a-z0-9_]{1,39}){0,2}$'
         and not private.shows_token(p_run_id, p_error) then p_error
    else 'unspecified_error' end;
$$;

-- A saved place must be small and must not carry a link or a token (a provider's "next page" link often
-- has the access token in it). Refused loudly: it is a fault in the connector.
create or replace function private.check_resume(p_run_id uuid, p_resume jsonb) returns void
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_resume is not null and (jsonb_typeof(p_resume) <> 'object' or length(p_resume::text) > 4000
       or p_resume::text ~* '://|access_token|refresh_token|client_secret|bearer '
       or private.shows_token(p_run_id, p_resume::text)) then
    raise exception using errcode = '22023', message = 'sync: a saved place is a small object with no link and no token in it';
  end if;
end $$;

create or replace function public.sync_connections(p_provider text)
  returns table (connection_id uuid, ready boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, private.token_stored(c.secret_ref)
  from public.integration_connections c
  where c.provider::text = p_provider
  order by c.created_at, c.id;
$$;

-- Takes the connection's lock and opens the run. state: started, busy (another run holds the lock) or
-- not_connected (no such connection, or no token in Vault). resume is where the job's last run stopped.
create or replace function public.sync_start(p_connection_id uuid, p_job text, p_lease_seconds int default 300)
  returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  c public.integration_connections;
  v_resume jsonb;
  v_id uuid;
begin
  if p_job is null or p_job !~ '^[a-z][a-z0-9._-]{2,59}$' then
    raise exception using errcode = '22023', message = 'sync_start: a job name is needed';
  end if;
  select * into c from public.integration_connections x where x.id = p_connection_id for update;
  if not found or not private.token_stored(c.secret_ref) then
    return jsonb_build_object('state', 'not_connected');
  end if;
  update public.sync_runs r
  set status = 'failed', error = 'lease_expired', finished_at = coalesce(r.lease_until, now()), lease_until = null, updated_at = now()
  where r.connection_id = c.id and r.status = 'running' and coalesce(r.lease_until, '-infinity') <= now();
  if exists (select 1 from public.sync_runs r where r.connection_id = c.id and r.status = 'running') then
    return jsonb_build_object('state', 'busy');
  end if;
  select r.resume into v_resume from public.sync_runs r
  where r.provider = c.provider and r.job = p_job and r.connection_id = c.id
  order by r.started_at desc, r.created_at desc limit 1;
  insert into public.sync_runs (provider, job, connection_id, started_at, status, lease_until, resume,
                                rows_in, rows_upserted, rows_failed, targets_failed)
  values (c.provider, p_job, c.id, clock_timestamp(), 'running',
          now() + make_interval(secs => least(greatest(coalesce(p_lease_seconds, 300), 60), 900)), v_resume, 0, 0, 0, 0)
  returning id into v_id;
  return jsonb_build_object('state', 'started', 'run_id', v_id, 'account_ref', c.account_ref, 'resume', v_resume);
end $$;

create or replace function public.sync_secret(p_run_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.run_token(p_run_id);
$$;

-- After each page: the counts so far, the place to go on from, and a longer lease. False: the run no longer
-- holds the lock, and must stop.
create or replace function public.sync_progress(p_run_id uuid, p_counts jsonb, p_resume jsonb, p_lease_seconds int default 300)
  returns boolean
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform private.check_resume(p_run_id, p_resume);
  update public.sync_runs r
  set rows_in = (p_counts ->> 'rows_in')::int, rows_upserted = (p_counts ->> 'rows_upserted')::int,
      rows_failed = (p_counts ->> 'rows_failed')::int, targets_total = (p_counts ->> 'targets_total')::int,
      targets_failed = (p_counts ->> 'targets_failed')::int, resume = p_resume, updated_at = now(),
      lease_until = now() + make_interval(secs => least(greatest(coalesce(p_lease_seconds, 300), 60), 900))
  where r.id = p_run_id and r.status = 'running';
  return found;
end $$;

-- Closes the run and frees the lock, then says what it means for the connection:
--   ok, partial    connected, unless p_connection_status says the token failed on the way;
--   failed         p_connection_status when the provider refused the token, else the status stays and only
--                  last_error is written (a provider's bad hour is not a lost connection).
-- last_ok_at moves at most hourly (the table is audited; sync_runs has every run). Then the alert rules that
-- read this data run (p_alert_rules, and integration_stale), so an alert never waits for the next cron.
create or replace function public.sync_finish(p_run_id uuid, p_status text, p_counts jsonb, p_error text, p_resume jsonb,
                                              p_connection_status text default null, p_token_expires_at timestamptz default null,
                                              p_alert_rules text[] default '{}')
  returns boolean
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r public.sync_runs;
  v_error text;
  v_status public.connection_status := p_connection_status::public.connection_status;
  v_rule text;
begin
  if p_status is null or p_status not in ('ok', 'partial', 'failed') then
    raise exception using errcode = '22023', message = 'sync_finish: status is ok, partial or failed';
  end if;
  perform private.check_resume(p_run_id, p_resume);
  v_error := private.sync_error_code(p_run_id, case when p_status <> 'ok' then coalesce(p_error, 'unspecified_error') end);
  update public.sync_runs x
  set status = p_status::public.run_status, finished_at = clock_timestamp(), lease_until = null, error = v_error,
      rows_in = (p_counts ->> 'rows_in')::int, rows_upserted = (p_counts ->> 'rows_upserted')::int,
      rows_failed = (p_counts ->> 'rows_failed')::int, targets_total = (p_counts ->> 'targets_total')::int,
      targets_failed = (p_counts ->> 'targets_failed')::int, resume = p_resume, updated_at = now()
  where x.id = p_run_id and x.status = 'running'
  returning * into r;
  if not found then
    return false;
  end if;

  if v_status is null and p_status <> 'failed' then
    v_status := 'connected';
  end if;
  -- secret_ref null: the Portal Admin disconnected it while the run was on.
  update public.integration_connections c
  set status = coalesce(v_status, c.status), last_error = v_error,
      last_ok_at = case when p_status <> 'failed' then now() else c.last_ok_at end,
      token_expires_at = coalesce(p_token_expires_at, c.token_expires_at), updated_at = now()
  where c.id = r.connection_id and c.secret_ref is not null
    and ((c.status, c.last_error, c.token_expires_at)
           is distinct from (coalesce(v_status, c.status), v_error, coalesce(p_token_expires_at, c.token_expires_at))
         or (p_status <> 'failed' and coalesce(c.last_ok_at, '-infinity') < now() - interval '1 hour'));

  -- The run is recorded whatever happens to an alert.
  begin
    for v_rule in select distinct a.code from alerts.rules() a
                  where a.code = 'integration_stale' or a.code = any (coalesce(p_alert_rules, '{}')) loop
      perform alerts.run('all', now(), v_rule);
    end loop;
  exception when others then
    raise warning 'sync_finish: the alert rules after a sync failed (%)', sqlstate;
  end;
  return true;
end $$;

comment on function public.sync_connections(text) is 'P3-T01 runner: the connections of a provider, and whether each has a token in Vault. service_role only.';
comment on function public.sync_start(uuid, text, int) is 'P3-T01 runner: takes the connection''s lock and opens a sync_runs row. service_role only.';
comment on function public.sync_secret(uuid) is 'P3-T01 runner: the token of a run that holds its connection''s lock, else null. The only function that returns a token. service_role only.';
comment on function public.sync_progress(uuid, jsonb, jsonb, int) is 'P3-T01 runner: counts and place so far, and a longer lease; false when the lock is lost. service_role only.';
comment on function public.sync_finish(uuid, text, jsonb, text, jsonb, text, timestamptz, text[]) is 'P3-T01 runner: closes a run, sets the connection''s health and runs the alert rules that read its data. service_role only.';

revoke all on function private.sync_jobs(), private.sync_registry_calendar(), private.token_stored(text), private.run_token(uuid),
  private.shows_token(uuid, text), private.sync_error_code(uuid, text), private.check_resume(uuid, jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.sync_connections(text), public.sync_start(uuid, text, int), public.sync_secret(uuid),
  public.sync_progress(uuid, jsonb, jsonb, int), public.sync_finish(uuid, text, jsonb, text, jsonb, text, timestamptz, text[])
  from public, anon, authenticated;
grant execute on function public.sync_connections(text), public.sync_start(uuid, text, int), public.sync_secret(uuid),
  public.sync_progress(uuid, jsonb, jsonb, int), public.sync_finish(uuid, text, jsonb, text, jsonb, text, timestamptz, text[])
  to service_role;

-- P3-T01 (1 of 3): the integration framework's database side (docs/08 "Connector contract").
--
--   A. Spec columns (spec/spec.py, G-03): integration_connections.token_expires_at, connected_at;
--      sync_runs.connection_id, lease_until, rows_failed, targets_total, targets_failed, resume, has_more,
--      up_to_date, complete_at, secret_ref. One connection per provider. The Business Head reads
--      connections as the Founder does (user decision 2026-12-25).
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
-- only function that returns one: to the service role, for a run that holds the lock. The name must be
-- integ_<provider> or integ_<provider>_<something>, checked when it is written and again whenever it is read:
-- a connection can name neither another Vault secret of ours nor another provider's token. Errors are short
-- codes; a run's error or saved place that contains the token is refused.

-- =====================================================================================================
-- A. Columns (as spec/schema.sql)
-- =====================================================================================================
alter table public.integration_connections
  add column token_expires_at timestamptz,
  add column connected_at timestamptz;
comment on column public.integration_connections.scopes is 'Granted scopes [filled by: sys]';
comment on column public.integration_connections.secret_ref is 'Vault secret name, integ_<provider> or integ_<provider>_... (never the secret) [filled by: admin]';
comment on column public.integration_connections.connected_at is 'When this secret name was set; lateness counts from here [filled by: sys]';
comment on column public.integration_connections.token_expires_at is 'When the token stops working, if it does [filled by: admin]';

alter table public.sync_runs
  add column rows_failed int,
  add column targets_total int,
  add column targets_failed int,
  add column connection_id uuid references public.integration_connections(id),
  add column lease_until timestamptz,
  add column resume jsonb,
  add column has_more boolean generated always as (resume is not null) stored,
  add column up_to_date boolean,
  add column complete_at timestamptz,
  add column secret_ref text;
comment on column public.sync_runs.rows_failed is 'Read but not usable [filled by: sys]';
comment on column public.sync_runs.targets_total is 'Accounts, pages or sites to read [filled by: sys]';
comment on column public.sync_runs.targets_failed is 'Of those, how many failed [filled by: sys]';
comment on column public.sync_runs.error is 'First error, a short code (never a provider''s text) [filled by: sys]';
comment on column public.sync_runs.connection_id is 'The connection it ran for; one running run each [filled by: sys]';
comment on column public.sync_runs.lease_until is 'A running run past this has died [filled by: sys]';
comment on column public.sync_runs.resume is 'Where the next run goes on (accounts, windows, pages); empty when complete. Nobody signed in reads it [filled by: sys]';
comment on column public.sync_runs.has_more is 'Something is left for the next run [filled by: sys] [computed]';
comment on column public.sync_runs.up_to_date is 'False while an account is unread since the last good sync [filled by: sys]';
comment on column public.sync_runs.complete_at is 'Every account was read up to this time [filled by: sys]';
comment on column public.sync_runs.secret_ref is 'The Vault name the run started with. Nobody signed in reads it [filled by: sys]';

create index on public.sync_runs (connection_id);
create unique index sync_runs_one_running_idx on public.sync_runs (connection_id)
  where status = 'running' and connection_id is not null;
create index sync_runs_job_idx on public.sync_runs (provider, job, started_at desc);
create index sync_runs_started_idx on public.sync_runs (started_at desc);
-- Company-level connections: one per provider, so one token is never read by two runs at once.
create unique index integration_connections_provider_idx on public.integration_connections (provider);

-- resume holds the provider's own cursor, which can encode an account id (security L-5): column grants
-- instead of a table grant, as for the other tables with hidden columns.
revoke select on public.sync_runs from authenticated;
do $$
begin
  execute (select format('grant select (%s) on public.sync_runs to authenticated', string_agg(quote_ident(a.attname), ', ' order by a.attnum))
           from pg_attribute a
           where a.attrelid = 'public.sync_runs'::regclass and a.attnum > 0 and not a.attisdropped
             and a.attname not in ('resume', 'secret_ref'));
end $$;

-- The Business Head reads connections, as the Founder does (docs/04 §3; user decision 2026-12-25).
alter policy integration_connections_select on public.integration_connections
  using ((select public.my_role()) in ('founder', 'business_head', 'portal_admin'));
-- The same in the record check behind can_see_record, alerts and notify. The function is long and belongs to
-- every module, so its one line is changed where it stands: whatever else it holds by now is kept.
do $$
declare
  v_def text := pg_get_functiondef('private.can_read_record_content(text, uuid)'::regprocedure);
  v_old constant text := 'select public.my_role() in (''founder'', ''portal_admin'') into v from public.integration_connections x';
begin
  if position(v_old in v_def) = 0 then
    raise exception 'P3-T01: the integration_connection line of private.can_read_record_content was not found';
  end if;
  execute replace(v_def, v_old, 'select public.my_role() in (''founder'', ''business_head'', ''portal_admin'') into v from public.integration_connections x');
end $$;

-- =====================================================================================================
-- B. What the Portal Admin may write on a connection
-- =====================================================================================================
-- The one shape a token's name may have, for its provider (security M-2).
create or replace function private.secret_name_ok(p_provider text, p_ref text) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce(p_ref ~ '^integ_[a-z0-9_]{2,50}$'
                  and (p_ref = 'integ_' || p_provider or starts_with(p_ref, 'integ_' || p_provider || '_')), false);
$$;

-- Signed-in callers only (the runner and set_calendar_connection write as definer). The messages never repeat
-- the value: it may be a token pasted in the wrong box.
-- An account must look as its provider writes it, so that a key or a password pasted there is not kept (the
-- audit log is append-only; security L-1): digits and dashes, or a real address. Kiganto CRM and Finance
-- Invoice take none, and the panel has no box for one: we do not know what theirs look like.
-- TODO(Q-07), TODO(Q-08): their shape, here and in the panel.
-- The rule for the name is written out: the guard runs as the signed-in person, who may not call the private
-- helpers. The panel has the same rules (web/src/app/(app)/admin/integrations/_lib/integrations.ts).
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
    if (new.status, new.last_ok_at, new.last_error, new.connected_by, new.connected_at, new.scopes)
       is distinct from (old.status, old.last_ok_at, old.last_error, old.connected_by, old.connected_at, old.scopes) then
      raise exception using errcode = '42501', message = 'integration_connections: status, last success, last error, scopes and who connected when are set by the system';
    end if;
  end if;
  if new.secret_ref is not null and (tg_op = 'INSERT' or new.secret_ref is distinct from old.secret_ref)
     and not (new.secret_ref ~ '^integ_[a-z0-9_]{2,50}$'
              and (new.secret_ref = 'integ_' || new.provider::text or starts_with(new.secret_ref, 'integ_' || new.provider::text || '_'))) then
    raise exception using errcode = '22023',
      message = 'integration_connections: secret_ref is the name of a Vault secret, integ_ and the provider, then _ and small letters, digits or _ if needed (never the token itself)';
  end if;
  if new.account_ref is not null and (tg_op = 'INSERT' or new.account_ref is distinct from old.account_ref)
     and not (case
       when new.provider in ('meta', 'google_ads', 'linkedin', 'whatsapp') then new.account_ref ~ '^[0-9][0-9-]{3,24}$'
       when new.provider in ('kiganto_crm', 'finance_invoice') then false
       else length(new.account_ref) <= 120
              and new.account_ref ~ '^[A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@([a-z0-9]([a-z0-9-]*[a-z0-9])?[.])+[a-z]{2,}$' end) then
    raise exception using errcode = '22023',
      message = 'integration_connections: account_ref is the provider''s account number, or an address (never a token or a password)';
  end if;
  if tg_op = 'INSERT' then
    new.status := 'request_sent';
    new.scopes := null;
    new.last_ok_at := null;
    new.last_error := null;
    new.connected_by := public.current_person_id();
    new.connected_at := case when new.secret_ref is not null then now() end;
  elsif new.secret_ref is distinct from old.secret_ref then
    -- Another token, or none: what was known about the old one no longer holds.
    new.status := case when new.secret_ref is null then 'disconnected' else 'request_sent' end::public.connection_status;
    new.last_error := null;
    new.connected_by := public.current_person_id();
    new.connected_at := case when new.secret_ref is not null then now() end;
    if new.secret_ref is null then
      new.token_expires_at := null;
    end if;
  end if;
  return new;
end $$;
comment on function private.guard_integration_connections() is
  'P3-T01: signed-in writes on integration_connections. Health columns are the system''s; secret_ref is a Vault name (integ_...), and token-like values are refused without being repeated.';
revoke all on function private.guard_integration_connections(), private.secret_name_ok(text, text)
  from public, anon, authenticated, service_role;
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
create or replace function private.token_stored(p_provider text, p_ref text) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.secret_name_ok(p_provider, p_ref) and exists (select 1 from vault.secrets s where s.name = p_ref);
$$;

-- =====================================================================================================
-- D. The runner's RPCs
-- =====================================================================================================
-- The token of a run that holds its connection's lock, else null. Only while the connection still names the
-- secret the run started with (security L-3).
create or replace function private.run_token(p_run_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select ds.decrypted_secret
  from public.sync_runs r
  join public.integration_connections c on c.id = r.connection_id
  join vault.decrypted_secrets ds on ds.name = c.secret_ref
  where r.id = p_run_id and r.status = 'running' and r.lease_until > now() and c.secret_ref = r.secret_ref
    and private.token_stored(c.provider::text, c.secret_ref);
$$;

-- The token the run started with, whether or not its lease still runs or the connection still names it.
create or replace function private.run_token_value(p_run_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select ds.decrypted_secret
  from public.sync_runs r join vault.decrypted_secrets ds on ds.name = r.secret_ref
  where r.id = p_run_id and private.token_stored(r.provider::text, r.secret_ref);
$$;

-- Does this text contain the run's token, or any text of 8 characters or more anywhere inside a JSON token?
create or replace function private.shows_token(p_run_id uuid, p_text text) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_token text := private.run_token_value(p_run_id);
  v_parts text[];
begin
  if p_text is null or v_token is null then
    return false;
  end if;
  v_parts := array[v_token];
  if v_token is json then
    v_parts := v_parts || array(
      select x.v #>> '{}' from jsonb_path_query(v_token::jsonb, 'strict $.**') as x(v)
      where jsonb_typeof(x.v) = 'string' and length(x.v #>> '{}') >= 8);
  end if;
  return exists (select 1 from unnest(v_parts) x where x <> '' and position(x in p_text) > 0);
end $$;

-- An error as it may be stored: one of the framework's codes, http_<status>, or a provider's name and error
-- number (graph.190). Anything else, which could hold an account or a brand, is 'unspecified_error' (L-4). The
-- same list is CODES in _shared/runner.ts.
create or replace function private.sync_error_code(p_run_id uuid, p_error text) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_error is null then null
    when (p_error ~ '^(http_[1-5][0-9]{2}|(graph|google|youtube|linkedin)[.][0-9]{1,6})$'
          or p_error = any ('{token_missing,token_changed,lease_expired,time_limit,rate_limited,no_accounts,unusable_rows,page_repeats,too_many_pages,unsafe_cursor,too_large,bad_json,timeout,network,not_https,host_not_allowed,connector_error,internal_error}'::text[]))
         and not private.shows_token(p_run_id, p_error) then p_error
    else 'unspecified_error' end;
$$;

-- A saved place must be small and must not carry a link or a token (a provider's "next page" link often
-- has the access token in it). Refused loudly: it is a fault in the connector.
create or replace function private.check_resume(p_run_id uuid, p_resume jsonb) returns void
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_resume is not null and (jsonb_typeof(p_resume) <> 'object' or length(p_resume::text) > 40000
       or p_resume::text ~* '://|access_token|refresh_token|client_secret|bearer '
       or private.shows_token(p_run_id, p_resume::text)) then
    raise exception using errcode = '22023', message = 'sync: a saved place is a small object with no link and no token in it';
  end if;
end $$;

create or replace function public.sync_connections(p_provider text)
  returns table (connection_id uuid, ready boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, private.token_stored(c.provider::text, c.secret_ref)
  from public.integration_connections c
  where c.provider::text = p_provider
  order by c.created_at, c.id;
$$;

-- Takes the connection's lock and opens the run. state: started, busy (another run holds the lock) or
-- not_connected (no such connection, or no token in Vault). resume is where the job's last run stopped;
-- last_complete_at is up to when every account was read, so that a connector can read every day since.
create or replace function public.sync_start(p_connection_id uuid, p_job text, p_lease_seconds int default 300)
  returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  c public.integration_connections;
  v_resume jsonb;
  v_complete timestamptz;
  v_id uuid;
begin
  if p_job is null or p_job !~ '^[a-z][a-z0-9._-]{2,59}$' then
    raise exception using errcode = '22023', message = 'sync_start: a job name is needed';
  end if;
  select * into c from public.integration_connections x where x.id = p_connection_id for update;
  if not found or not private.token_stored(c.provider::text, c.secret_ref) then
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
  select max(r.complete_at) into v_complete from public.sync_runs r
  where r.provider = c.provider and r.job = p_job and r.connection_id = c.id;
  insert into public.sync_runs (provider, job, connection_id, secret_ref, started_at, status, lease_until, resume,
                                rows_in, rows_upserted, rows_failed, targets_failed)
  values (c.provider, p_job, c.id, c.secret_ref, clock_timestamp(), 'running',
          now() + make_interval(secs => least(greatest(coalesce(p_lease_seconds, 300), 60), 900)), v_resume, 0, 0, 0, 0)
  returning id into v_id;
  return jsonb_build_object('state', 'started', 'run_id', v_id, 'account_ref', c.account_ref, 'resume', v_resume,
                            'last_complete_at', v_complete);
end $$;

create or replace function public.sync_secret(p_run_id uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select private.run_token(p_run_id);
$$;

-- After each page: the counts so far, the place to go on from, and a longer lease. False: the run no longer
-- holds the lock, and must stop. A connection that was disconnected or given another secret name closes the
-- run here: what follows would be read with a token nobody chose any more.
create or replace function public.sync_progress(p_run_id uuid, p_counts jsonb, p_resume jsonb, p_lease_seconds int default 300)
  returns boolean
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if private.run_token_value(p_run_id) is null
     or not exists (select 1 from public.sync_runs r join public.integration_connections c on c.id = r.connection_id
                    where r.id = p_run_id and c.secret_ref = r.secret_ref) then
    update public.sync_runs r
    set status = 'failed', error = 'token_changed', finished_at = clock_timestamp(), lease_until = null, updated_at = now()
    where r.id = p_run_id and r.status = 'running';
    return false;
  end if;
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
-- p_up_to_date false: some account is unread since the last time. That is recorded, but it is no good sync: the
-- connection's last success and integration_stale do not move. p_complete_at: every account was read up to then,
-- which becomes the last success; not the time of this run, because a long account can have been begun hours ago.
-- The connection is left alone when it no longer names the secret the run used.
-- last_ok_at moves by 50 minutes or more (the table is audited; sync_runs has every run). Then the alert rules that
-- read this data run (p_alert_rules, and integration_stale), so an alert never waits for the next cron.
create or replace function public.sync_finish(p_run_id uuid, p_status text, p_counts jsonb, p_error text, p_resume jsonb,
                                              p_connection_status text default null, p_token_expires_at timestamptz default null,
                                              p_alert_rules text[] default '{}', p_up_to_date boolean default true,
                                              p_complete_at timestamptz default null)
  returns boolean
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r public.sync_runs;
  v_error text;
  v_status public.connection_status := p_connection_status::public.connection_status;
  v_rule text;
  v_fresh boolean := p_status <> 'failed' and coalesce(p_up_to_date, true);
  v_ok_at timestamptz := coalesce(least(p_complete_at, now()), now());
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
      targets_failed = (p_counts ->> 'targets_failed')::int, updated_at = now(),
      up_to_date = case when p_status <> 'failed' then v_fresh end, complete_at = case when p_complete_at is not null then least(p_complete_at, now()) end,
      -- With no token left to compare a new place with, the last checked one stays (security L-2).
      resume = case when p_resume is null or private.run_token_value(p_run_id) is not null then p_resume else x.resume end
  where x.id = p_run_id and x.status = 'running'
  returning * into r;
  if not found then
    return false;
  end if;

  if v_status is null and p_status <> 'failed' then
    v_status := 'connected';
  end if;
  update public.integration_connections c
  set status = coalesce(v_status, c.status), last_error = v_error,
      last_ok_at = case when v_fresh then greatest(c.last_ok_at, v_ok_at) else c.last_ok_at end,
      token_expires_at = coalesce(p_token_expires_at, c.token_expires_at), updated_at = now()
  where c.id = r.connection_id and c.secret_ref = r.secret_ref
    and ((c.status, c.last_error, c.token_expires_at)
           is distinct from (coalesce(v_status, c.status), v_error, coalesce(p_token_expires_at, c.token_expires_at))
         or (v_fresh and coalesce(c.last_ok_at, '-infinity') < v_ok_at - interval '50 minutes'));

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
comment on function public.sync_finish(uuid, text, jsonb, text, jsonb, text, timestamptz, text[], boolean, timestamptz) is 'P3-T01 runner: closes a run, sets the connection''s health and runs the alert rules that read its data. service_role only.';

revoke all on function private.sync_jobs(), private.sync_registry_calendar(), private.token_stored(text, text), private.run_token(uuid),
  private.run_token_value(uuid),
  private.shows_token(uuid, text), private.sync_error_code(uuid, text), private.check_resume(uuid, jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.sync_connections(text), public.sync_start(uuid, text, int), public.sync_secret(uuid),
  public.sync_progress(uuid, jsonb, jsonb, int), public.sync_finish(uuid, text, jsonb, text, jsonb, text, timestamptz, text[], boolean, timestamptz)
  from public, anon, authenticated;
grant execute on function public.sync_connections(text), public.sync_start(uuid, text, int), public.sync_secret(uuid),
  public.sync_progress(uuid, jsonb, jsonb, int), public.sync_finish(uuid, text, jsonb, text, jsonb, text, timestamptz, text[], boolean, timestamptz)
  to service_role;

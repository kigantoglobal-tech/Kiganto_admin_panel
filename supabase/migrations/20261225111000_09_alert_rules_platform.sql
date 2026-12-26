-- P3-T01 (2 of 3): the integration_stale alert (docs/03 §5, spec A("integration_stale")), in P1-T13's engine.
--
-- "Hourly sources older than 3 hours, daily sources older than 30 hours", every 15 minutes, cleared by a
-- successful sync. A source is a job of private.sync_jobs() on a connection that is, or was, working. A
-- provider that was never connected is "Not connected" on the page, never an alert.
--   integration_stale:<connection>       the Portal Admin (the Founder when nobody holds that role)
--   integration_stale:<connection>:ads   the Digital Marketing Head, for Meta and Google Ads, when it is
--                                        still true after 1 working day (the spec gives no time; the same as
--                                        P1-T21's). A hit and not a ladder step: a step cannot be limited
--                                        to ads data. It opens in the inbox: the Digital Marketing Head
--                                        does not read connections (docs/04 §3).
-- The text names the provider and a time, or a number of accounts; never a brand (docs/04: the Portal Admin
-- sees no business records).

-- The sources that are late at p_now: one row per connection and job, and one per connection whose own sync
-- works while some of its connected ad accounts are not being read (job null, accounts > 0).
create or replace function private.stale_sources(p_now timestamptz default now())
  returns table (connection_id uuid, provider text, job text, since timestamptz, synced boolean, accounts int)
  language sql stable security definer set search_path = public, pg_temp as $$
  with src as (
    select c.id, c.provider, c.created_at, c.last_ok_at, c.connected_at, j.job, j.token,
           case j.cadence when 'hourly' then interval '3 hours' else interval '30 hours' end as max_age,
           s.created_at as token_at
    from public.integration_connections c
    join private.sync_jobs() j on j.provider = c.provider::text
    left join vault.secrets s on s.name = c.secret_ref and private.token_stored(c.provider::text, c.secret_ref)
    where case when j.token = 'vault' then c.secret_ref is not null and (s.id is not null or c.last_ok_at is not null)
               else c.last_ok_at is not null and (c.status = 'connected' or c.last_error is not null) end
  ), seen as (
    select src.*,
      -- Good up to when every account was read (complete_at), not up to when a run ended. A run that left one
      -- unread is no good sync (up_to_date false; null: not the runner's).
      (select coalesce(r.complete_at, r.finished_at) from public.sync_runs r
       where r.provider = src.provider and r.job = src.job and r.status in ('ok', 'partial')
         and r.up_to_date is not false and (r.connection_id = src.id or r.connection_id is null)
       order by r.started_at desc limit 1) as ok_at,
      (select min(r.started_at) from public.sync_runs r
       where r.provider = src.provider and r.job = src.job and r.connection_id = src.id
         and r.started_at >= coalesce(src.connected_at, '-infinity')) as first_run
    from src
  ), late as (
    -- Never succeeded: counted from its first try, or while it was never tried from when it could have been.
    -- Never from before the connection was last set up: one made again after a break gets its full time.
    select x.id, x.provider::text as provider, x.job, x.since, coalesce(x.ok_at >= x.since, false) as synced
    from (select seen.*, greatest(coalesce(ok_at, first_run, greatest(created_at, token_at, last_ok_at)), connected_at) as since
          from seen) x
    where x.since < p_now - x.max_age
  )
  select l.id, l.provider, l.job, l.since, l.synced, 0 from late l
  union all
  select s.id, s.provider::text, null, min(greatest(coalesce(a.last_synced_at, a.created_at), s.connected_at)), true, count(*)::int
  from (select distinct src.id, src.provider, src.connected_at from src where src.max_age = interval '3 hours') s
  join public.ad_accounts a on (a.platform::text, s.provider::text) in (('meta', 'meta'), ('google', 'google_ads'))
  where a.connection_status = 'connected'
    and greatest(coalesce(a.last_synced_at, a.created_at), s.connected_at) < p_now - interval '3 hours'
    and not exists (select 1 from late l where l.id = s.id)
  group by s.id, s.provider;
$$;
comment on function private.stale_sources(timestamptz) is
  'P3-T01: the synced sources that are late (hourly: 3 hours, daily: 30 hours). Read by integration_stale, alerts.source_stale and public.integration_health.';

-- For the rules that read synced data (ads, social, SEO): skip the rule while its source is late, or has never
-- read every account (then some have no data at all), so an alert is never raised on old or missing data
-- (docs/03 §5).
create or replace function alerts.source_stale(p_provider text, p_now timestamptz default now()) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from private.stale_sources(p_now) s where s.provider = p_provider and s.job is not null)
      or exists (select 1 from public.sync_runs r join private.sync_jobs() j on j.job = r.job and j.provider = r.provider::text
                 where r.provider::text = p_provider and r.status in ('ok', 'partial')
                 group by r.job having bool_and(r.up_to_date is false));
$$;
comment on function alerts.source_stale(text, timestamptz) is 'P3-T01: is this provider''s data out of date, or not every account read yet? Rules on synced data skip while it is.';

create or replace function alerts.provider_name(p_provider text) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case p_provider
    when 'meta' then 'Meta' when 'google_ads' then 'Google Ads' when 'ga4' then 'Google Analytics'
    when 'search_console' then 'Search Console' when 'google_calendar' then 'Google Calendar'
    when 'youtube' then 'YouTube' when 'linkedin' then 'LinkedIn' when 'whatsapp' then 'WhatsApp'
    when 'kiganto_crm' then 'Kiganto CRM' when 'finance_invoice' then 'Finance Invoice'
    else initcap(replace(p_provider, '_', ' ')) end;
$$;

create or replace function alerts.registry_platform()
  returns table (code text, bucket text, first_also text[], ladder jsonb, cleared text)
  language sql immutable set search_path = public, pg_temp as $$
  values ('integration_stale', '15m', '{}'::text[], '[]'::jsonb, 'Cleared: the data is up to date, or the connection was changed or taken off.');
$$;
comment on function alerts.registry_platform() is 'The platform rule (P3-T01): integration_stale.';

create or replace function alerts.rule_integration_stale(p_now timestamptz default now()) returns setof alerts.hit
  language sql stable security definer set search_path = public, pg_temp as $$
  with late as (
    select s.connection_id, s.provider, min(s.since) as since, bool_or(s.synced) as synced, max(s.accounts) as accounts
    from private.stale_sources(p_now) s group by s.connection_id, s.provider
  ), told as (
    select l.*, 'integration_stale:' || l.connection_id as k, '/admin/integrations' as link,
           coalesce(setup.holder('portal_admin'), setup.holder('founder')) as owner_id
    from late l
    union all
    select l.*, 'integration_stale:' || l.connection_id || ':ads', '/inbox', d.id
    from late l cross join lateral (select setup.holder('digital_marketing_head') as id) d
    where l.provider in ('meta', 'google_ads') and d.id is not null
      and exists (select 1 from public.alerts x
                  where x.dedupe_key = 'integration_stale:' || l.connection_id and x.state in ('open', 'acknowledged', 'snoozed')
                    and work.add_working_hours(x.first_seen_at, work.day_hours(), d.id) <= p_now)
  )
  select t.k, 'integration_connection'::text, t.connection_id, t.owner_id, alerts.rule_severity('integration_stale'),
         'Data out of date: ' || alerts.provider_name(t.provider),
         case when t.accounts > 0 then t.accounts || case when t.accounts = 1 then ' ad account has' else ' ad accounts have' end
                || ' not been read for more than 3 hours.'
              when t.synced then 'Last successful sync ' || alerts.at_text(t.since) || '.'
              else 'No sync has read every account since ' || alerts.at_text(t.since) || '.' end
           || ' Figures from it may be old.',
         t.link, null::text, null::uuid, null::uuid
  from told t
  where t.owner_id is not null;
$$;

-- What the integrations page and the Portal Admin's home may know beyond the rows they read themselves:
-- whether a token is stored, since when the data is late, and whether the last run of a job failed. The Founder,
-- the Business Head and the Portal Admin, the readers of integration_connections (docs/04 §3).
create or replace function public.integration_health()
  returns table (connection_id uuid, token_stored boolean, stale_since timestamptz, last_run_failed boolean, all_read boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select c.id, private.token_stored(c.provider::text, c.secret_ref),
         (select min(s.since) from private.stale_sources() s where s.connection_id = c.id),
         -- By provider: sync-calendar records its runs without a connection, and there is one connection each.
         exists (select 1 from (select distinct on (r.job) r.status from public.sync_runs r
                                where r.provider = c.provider and r.status <> 'running'
                                  and r.started_at >= coalesce(c.connected_at, '-infinity')
                                order by r.job, r.started_at desc) x where x.status = 'failed'),
         not exists (select 1 from (select distinct on (r.job) r.up_to_date from public.sync_runs r
                                    where r.provider = c.provider and r.status in ('ok', 'partial')
                                      and r.started_at >= coalesce(c.connected_at, '-infinity')
                                    order by r.job, r.started_at desc) x where x.up_to_date is false)
  from public.integration_connections c
  where (select public.my_role()) in ('founder', 'business_head', 'portal_admin');
$$;
comment on function public.integration_health() is
  'P3-T01: per connection, whether a token is stored (never the token), since when its data is late, whether a job''s last run failed, and whether every account was read. Founder, Business Head and Portal Admin; nothing for anyone else.';

revoke all on function private.stale_sources(timestamptz), alerts.source_stale(text, timestamptz), alerts.provider_name(text),
  alerts.registry_platform(), alerts.rule_integration_stale(timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function public.integration_health() from public, anon;
grant execute on function public.integration_health() to authenticated;

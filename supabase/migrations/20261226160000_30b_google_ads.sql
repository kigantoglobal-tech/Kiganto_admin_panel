-- P3-T03 (1 of 2): what the Google Ads sync needs on top of 20261226020000_30_ads_sync (docs/08 "Google Ads API").
--
--   ad_metrics_daily.search_impression_share   Google has it, Meta has not (spec/spec.py, G-03)
--   sync_runs.operations                       what a run used of the provider's daily limit
--   public.sync_run_operations                 writes it, from the connector
--   public.ads_sync_write_google               ads_sync_write, and the impression share of its days
-- Accounts, days, spend, campaigns and health go through the public.ads_sync_* functions, and runs through
-- the runner's, both unchanged.

alter table public.ad_metrics_daily add column search_impression_share numeric(5,4);
comment on column public.ad_metrics_daily.search_impression_share is 'Google Search: share of the possible impressions, 0 to 1 (0.0999: under 10%). Shown per day, never averaged [filled by: integ.google_ads]';

alter table public.sync_runs add column operations int;
comment on column public.sync_runs.operations is 'Requests that count against the provider''s daily limit (Google Ads) [filled by: sys]';
-- sync_runs has column grants (20261225110000): whoever reads the other counts reads this one.
grant select (operations) on public.sync_runs to authenticated;

-- The run that holds the provider's connection (there is at most one, 20261225110000) has used this many so far. The
-- whole number each time, so a repeated call adds nothing. A run whose connector does not count: null, not 0.
create or replace function public.sync_run_operations(p_provider text, p_operations int) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  update public.sync_runs r
  set operations = p_operations, updated_at = now()
  from public.integration_connections c
  where c.id = r.connection_id and c.provider::text = p_provider and r.status = 'running'
    and p_operations > coalesce(r.operations, 0);
$$;
comment on function public.sync_run_operations(text, int) is 'P3-T03: what the running sync of a provider used of its daily limit so far (sync_runs.operations). service_role only.';
revoke all on function public.sync_run_operations(text, int) from public, anon, authenticated;
grant execute on function public.sync_run_operations(text, int) to service_role;

-- The same rows, on the same keys, plus search_impression_share (0 to 1) on a "day". Empty: Google gave none (no
-- Search campaign, or too few searches).
create or replace function public.ads_sync_write_google(p_ad_account_id uuid, p_rows jsonb) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_written int;
begin
  if not exists (select 1 from public.ad_accounts a where a.id = p_ad_account_id and a.platform = 'google') then
    raise exception using errcode = '22023', message = 'ads_sync_write_google: an entered Google Ads account is needed';
  end if;
  v_written := public.ads_sync_write(p_ad_account_id, p_rows);
  update public.ad_metrics_daily m
  set search_impression_share = x.share
  from (select (r ->> 'date')::date as date, c.id as campaign_id,
               (r ->> 'search_impression_share')::numeric(5,4) as share
        from jsonb_array_elements(p_rows) r
        left join public.ad_campaigns c on c.ad_account_id = p_ad_account_id and c.external_id = r ->> 'campaign'
        where r ->> 'kind' = 'day') x
  where m.ad_account_id = p_ad_account_id and m.date = x.date and m.campaign_id is not distinct from x.campaign_id
    and m.search_impression_share is distinct from x.share;
  return v_written;
end $$;
comment on function public.ads_sync_write_google(uuid, jsonb) is 'P3-T03 Google Ads sync: ads_sync_write, and the search impression share of its days. service_role only.';
revoke all on function public.ads_sync_write_google(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ads_sync_write_google(uuid, jsonb) to service_role;

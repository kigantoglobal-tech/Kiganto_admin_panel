-- P3-T02 (1 of 2): what an ads sync writes (docs/08 "Meta Marketing API"). Called by the edge function with the
-- service role only; no policy and no grant on a table changes. Written for both ad platforms: sync-meta
-- uses it now, and a second platform only sends the same rows.
--
--   ads_sync_targets        the accounts the team entered. The sync never creates one.
--   ads_sync_write          one page of rows of one account, on the natural keys: the same page twice is the same
--                           data. Only the columns the platform fills are touched; what people entered (caps,
--                           targets, launch plan, priority, studio item) and qualified_leads never are.
--   ads_sync_done           one account's freshness, health and last error
--   ads_sync_token_refused  the connection's token is refused: every account that worked shows it
--
-- Money arrives in paise. An account that is not in INR sends none (its money columns are empty), and says so in
-- last_error: currency_not_inr.
-- ad_accounts, ad_campaigns and ad_creatives are audited, so a row that did not change is not written.
--
-- Two changes on ad_accounts: history_read_at (spec/spec.py, G-03), and one form of the account's number, digits
-- only. With act_123 and 123 both accepted one account was read twice and its brand's spend doubled.

alter table public.ad_accounts add column history_read_at timestamptz;
comment on column public.ad_accounts.history_read_at is 'When the first nightly read, which goes back 35 days, was finished; empty: the next one goes back as far [filled by: sys]';
comment on column public.ad_accounts.external_id is 'The account number, digits only: no act_, no dashes [filled by: tl, admin]';
alter table public.ad_accounts add constraint ad_accounts_external_id_digits check (external_id ~ '^[1-9][0-9]{2,23}$');
-- Nobody signed in writes history_read_at. The list of guards belongs to every module, so its one line is changed
-- where it stands: whatever else it holds by now is kept.
do $$
declare
  v_def text := pg_get_functiondef('private.column_guard_rules()'::regprocedure);
  v_old constant text := '(''ad_accounts'', ''system'', null, array[''last_synced_at'', ''last_error'']';
begin
  if position(v_old in v_def) = 0 then
    raise exception 'P3-T02: the ad_accounts line of private.column_guard_rules was not found';
  end if;
  execute replace(v_def, v_old, '(''ad_accounts'', ''system'', null, array[''last_synced_at'', ''last_error'', ''history_read_at'']');
end $$;

create or replace function private.ads_platform(p_provider text) returns public.ad_platform
  language sql immutable set search_path = public, pg_temp as $$
  select (case p_provider when 'meta' then 'meta' when 'google_ads' then 'google' end)::public.ad_platform;
$$;

-- is_new: no nightly read was finished yet, so it goes back further than the usual days. Not judged by the days that
-- are stored: an hourly run, or a nightly one that failed half way, may have written old ones.
-- awaited: never read, and the platform may not have given us access yet (Target.awaited in _shared/connector.ts).
create or replace function public.ads_sync_targets(p_provider text)
  returns table (ad_account_id uuid, external_id text, objective text, is_new boolean, awaited boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select a.id, a.external_id, a.objective::text,
         a.history_read_at is null, a.connection_status = 'request_sent' and a.last_synced_at is null
  from public.ad_accounts a
  where a.platform = private.ads_platform(p_provider)
  order by a.id;
$$;

-- p_rows, by kind (made by sync-*/, one array of at most 500):
--   account   name, currency, status (connection_status)
--   day       date, campaign (its id at the platform; null: the account's total), campaign_name,
--             campaign_objective, spend, impressions, clicks, results, leads, purchases, revenue, frequency
--   spend     at, spend: today's spend so far
--   campaign  id, name, status, objective, daily_budget, started_on (its start time's day)
--   ad        id, name, status, format, thumbnail_url, spend_28d, results_28d, ctr_28d, frequency_7d, ctr_change_pct
--   ad_gone   id, status: archived or deleted; never makes a row
-- Answers how many rows were written: rows that are the same as before are not counted.
create or replace function public.ads_sync_write(p_ad_account_id uuid, p_rows jsonb) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int;
  v_written int := 0;
begin
  perform 1 from public.ad_accounts a where a.id = p_ad_account_id;
  if not found or p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception using errcode = '22023', message = 'ads_sync_write: an entered account and at most 500 rows are needed';
  end if;

  update public.ad_accounts a
  set name = coalesce(x.name, a.name), currency = coalesce(x.currency, a.currency), connection_status = x.status, updated_at = now()
  from (select r ->> 'name' as name, r ->> 'currency' as currency, (r ->> 'status')::public.connection_status as status
        from jsonb_array_elements(p_rows) r where r ->> 'kind' = 'account' limit 1) x
  where a.id = p_ad_account_id
    and (a.name, a.currency, a.connection_status) is distinct from (coalesce(x.name, a.name), coalesce(x.currency, a.currency), x.status);
  get diagnostics n = row_count;
  v_written := v_written + n;

  -- The platform's list of campaigns. One that is archived or deleted and was never here is not brought in.
  insert into public.ad_campaigns as c (ad_account_id, external_id, name, status, objective, daily_budget)
  select distinct on (r ->> 'id') p_ad_account_id, r ->> 'id', r ->> 'name', r ->> 'status', r ->> 'objective', (r ->> 'daily_budget')::bigint
  from jsonb_array_elements(p_rows) r
  where r ->> 'kind' = 'campaign'
    and (coalesce(r ->> 'status', '') not in ('ARCHIVED', 'DELETED')
         or exists (select 1 from public.ad_campaigns e where e.ad_account_id = p_ad_account_id and e.external_id = r ->> 'id'))
  order by r ->> 'id'
  on conflict (ad_account_id, external_id) do update
  set name = excluded.name, status = excluded.status, objective = excluded.objective, daily_budget = excluded.daily_budget, updated_at = now()
  where (c.name, c.status, c.objective, c.daily_budget) is distinct from (excluded.name, excluded.status, excluded.objective, excluded.daily_budget);
  get diagnostics n = row_count;
  v_written := v_written + n;

  -- A campaign that spent before the list was read again: its row now, the rest of it with the next list.
  insert into public.ad_campaigns (ad_account_id, external_id, name, objective)
  select distinct on (r ->> 'campaign') p_ad_account_id, r ->> 'campaign', r ->> 'campaign_name', r ->> 'campaign_objective'
  from jsonb_array_elements(p_rows) r
  where r ->> 'kind' = 'day' and r ->> 'campaign' is not null
  order by r ->> 'campaign'
  on conflict (ad_account_id, external_id) do nothing;

  insert into public.ad_metrics_daily as m (ad_account_id, campaign_id, date, spend, impressions, clicks, results, leads, purchases,
                                            revenue, frequency, synced_at)
  select distinct on (c.id, (r ->> 'date')::date) p_ad_account_id, c.id, (r ->> 'date')::date, (r ->> 'spend')::bigint,
         (r ->> 'impressions')::bigint, (r ->> 'clicks')::bigint, (r ->> 'results')::numeric, (r ->> 'leads')::numeric,
         (r ->> 'purchases')::numeric, (r ->> 'revenue')::bigint, (r ->> 'frequency')::numeric, now()
  from jsonb_array_elements(p_rows) r
  left join public.ad_campaigns c on c.ad_account_id = p_ad_account_id and c.external_id = r ->> 'campaign'
  where r ->> 'kind' = 'day'
  order by c.id, (r ->> 'date')::date
  on conflict (ad_account_id, date, campaign_id) do update
  set spend = excluded.spend, impressions = excluded.impressions, clicks = excluded.clicks, results = excluded.results,
      leads = excluded.leads, purchases = excluded.purchases, revenue = excluded.revenue, frequency = excluded.frequency,
      synced_at = excluded.synced_at;
  get diagnostics n = row_count;
  v_written := v_written + n;

  -- The first delivery day, only where we can know it: every day since the campaign began has been read. Reading
  -- starts 7 days back, so a campaign that began earlier than 6 days before its row was made may have delivered
  -- before that; its launch day stays empty (G-10).
  update public.ad_campaigns c
  set launched_on = d.day, updated_at = now()
  from jsonb_array_elements(p_rows) r
  cross join lateral (select min(m.date) as day from public.ad_campaigns k join public.ad_metrics_daily m on m.campaign_id = k.id
                      where k.ad_account_id = p_ad_account_id and k.external_id = r ->> 'id' and m.impressions > 0) d
  where r ->> 'kind' = 'campaign' and c.ad_account_id = p_ad_account_id and c.external_id = r ->> 'id'
    and c.launched_on is null and d.day is not null
    and (r ->> 'started_on')::date >= (c.created_at at time zone 'Asia/Kolkata')::date - 6;

  insert into public.ad_spend_intraday (ad_account_id, captured_at, spend_today)
  select distinct on ((r ->> 'at')::timestamptz) p_ad_account_id, (r ->> 'at')::timestamptz, (r ->> 'spend')::bigint
  from jsonb_array_elements(p_rows) r
  where r ->> 'kind' = 'spend'
  order by (r ->> 'at')::timestamptz
  on conflict (ad_account_id, captured_at) do nothing;
  get diagnostics n = row_count;
  v_written := v_written + n;

  -- fatigued: frequency over 3.5 in 7 days and CTR down more than 30% week on week (spec ad_creatives, alert
  -- creative_fatigue); empty while either is not known.
  insert into public.ad_creatives as c (ad_account_id, external_ad_id, name, format, thumbnail_url, status, spend_28d, results_28d,
                                        ctr_28d, frequency_7d, ctr_change_pct, fatigued)
  select distinct on (x.id) p_ad_account_id, x.id, x.name, x.format::public.creative_format, x.thumbnail_url, x.status, x.spend_28d,
         x.results_28d, x.ctr_28d, x.frequency_7d, x.ctr_change_pct, x.frequency_7d > 3.5 and x.ctr_change_pct < -30
  from jsonb_array_elements(p_rows) r
  cross join lateral jsonb_to_record(r) as x (id text, name text, format text, thumbnail_url text, status text, spend_28d bigint,
    results_28d numeric, ctr_28d numeric(6,3), frequency_7d numeric(6,2), ctr_change_pct numeric(6,2))
  where r ->> 'kind' = 'ad'
  order by x.id
  on conflict (ad_account_id, external_ad_id) do update
  set name = excluded.name, format = excluded.format, thumbnail_url = excluded.thumbnail_url, status = excluded.status,
      spend_28d = excluded.spend_28d, results_28d = excluded.results_28d, ctr_28d = excluded.ctr_28d,
      frequency_7d = excluded.frequency_7d, ctr_change_pct = excluded.ctr_change_pct, fatigued = excluded.fatigued, updated_at = now()
  -- The picture's link is another one every night, so it alone is no reason to write (and audit) a row.
  where (c.name, c.format, c.thumbnail_url is null, c.status, c.spend_28d, c.results_28d, c.ctr_28d, c.frequency_7d, c.ctr_change_pct, c.fatigued)
    is distinct from (excluded.name, excluded.format, excluded.thumbnail_url is null, excluded.status, excluded.spend_28d, excluded.results_28d,
                      excluded.ctr_28d, excluded.frequency_7d, excluded.ctr_change_pct, excluded.fatigued);
  get diagnostics n = row_count;
  v_written := v_written + n;

  update public.ad_creatives c
  set status = r ->> 'status', updated_at = now()
  from jsonb_array_elements(p_rows) r
  where r ->> 'kind' = 'ad_gone' and c.ad_account_id = p_ad_account_id and c.external_ad_id = r ->> 'id'
    and c.status is distinct from r ->> 'status';
  get diagnostics n = row_count;
  return v_written + n;
end $$;

-- p_error null: the account was read to its end, and holds every change up to p_read_to (not now(): a long account
-- can have been begun hours ago). Else a short code, and p_status when we have no access to it.
-- An account that was never read stays request_sent: its access is still awaited, not lost.
-- p_history_read: it was a nightly read, with everything it brings; the next one needs no 35 days.
-- last_synced_at moves by 50 minutes or more, because the table is audited (as sync_finish does).
create or replace function public.ads_sync_done(p_ad_account_id uuid, p_read_to timestamptz, p_error text default null,
                                                p_status text default null, p_history_read boolean default false) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  with x as (
    select a.id,
      case when p_error is null then greatest(a.last_synced_at, least(p_read_to, now())) else a.last_synced_at end as synced,
      case when p_error is not null then private.sync_error_code(null, p_error)
           when a.currency <> 'INR' then 'currency_not_inr' end as error,
      case when p_error is null and a.connection_status = 'token_expired' then 'connected'
           when p_error is null or p_status is null
                or (a.connection_status = 'request_sent' and a.last_synced_at is null) then a.connection_status
           else p_status::public.connection_status end as status,
      case when p_error is null and p_history_read then coalesce(a.history_read_at, now()) else a.history_read_at end as history
    from public.ad_accounts a where a.id = p_ad_account_id
  )
  update public.ad_accounts a
  set last_synced_at = x.synced, last_error = x.error, connection_status = x.status, history_read_at = x.history, updated_at = now()
  from x
  where a.id = x.id
    and ((a.last_error, a.connection_status, a.history_read_at) is distinct from (x.error, x.status, x.history)
         or coalesce(a.last_synced_at, '-infinity') < x.synced - interval '50 minutes');
$$;

create or replace function public.ads_sync_token_refused(p_provider text, p_error text) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  update public.ad_accounts a
  set connection_status = 'token_expired', last_error = private.sync_error_code(null, p_error), updated_at = now()
  where a.platform = private.ads_platform(p_provider) and a.connection_status in ('connected', 'payment_issue');
$$;

comment on function public.ads_sync_targets(text) is 'P3-T02 ads sync: the ad accounts of a provider that the team entered. service_role only.';
comment on function public.ads_sync_write(uuid, jsonb) is 'P3-T02 ads sync: one page of accounts, days, spend, campaigns and ads of one account, on the natural keys. service_role only.';
comment on function public.ads_sync_done(uuid, timestamptz, text, text, boolean) is 'P3-T02 ads sync: an account''s freshness, health and last error after its turn. service_role only.';
comment on function public.ads_sync_token_refused(text, text) is 'P3-T02 ads sync: marks the accounts of a provider token_expired. service_role only.';

revoke all on function private.ads_platform(text) from public, anon, authenticated, service_role;
revoke all on function public.ads_sync_targets(text), public.ads_sync_write(uuid, jsonb),
  public.ads_sync_done(uuid, timestamptz, text, text, boolean), public.ads_sync_token_refused(text, text) from public, anon, authenticated;
grant execute on function public.ads_sync_targets(text), public.ads_sync_write(uuid, jsonb),
  public.ads_sync_done(uuid, timestamptz, text, text, boolean), public.ads_sync_token_refused(text, text) to service_role;

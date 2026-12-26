-- P3-T06 (2 of 3): what sync-seo writes (docs/08 "GA4 and Search Console"). Called by the edge function with the
-- service role only; no table, policy or grant on a table changes here.
--
--   seo_sync_targets   the sites with a property of this provider. The sync never creates one.
--   seo_sync_write     one page of rows of one site, on the natural keys: the same page twice is the same data. Each
--                      provider fills only its own columns. A day that is not in the answer is not written, so it
--                      stays missing (G-10).
--   seo_sync_done      up to when this source of the site was read, and its last error; a keyword that was not found
--                      lately loses its position
--
-- The run says which property and address it read. When the site has another one by now, nothing is written; the site
-- is locked meanwhile, so that it cannot be given one between the check and the writing.
-- p_provider: search_console or ga4.

-- is_new: this property was never read to its end, or not for 90 days, which is as far as a usual read goes back: all
-- the history the source keeps is read. awaited: never read, so we may still be waiting for the client's access.
create or replace function public.seo_sync_targets(p_provider text)
  returns table (site_id uuid, property text, domain text, is_new boolean, awaited boolean, keywords text[])
  language sql stable security definer set search_path = public, pg_temp as $$
  select s.id, x.property, s.domain, x.synced_at is null or x.synced_at < now() - interval '90 days', x.synced_at is null,
         case when p_provider = 'search_console'
           then array(select k.keyword from public.seo_keywords k where k.site_id = s.id and k.active order by k.keyword)
           else '{}'::text[] end
  from public.seo_sites s
  cross join lateral (select case p_provider when 'search_console' then s.gsc_property when 'ga4' then s.ga4_property_id end as property,
                             case p_provider when 'search_console' then s.gsc_synced_at when 'ga4' then s.ga4_synced_at end as synced_at) x
  where x.property is not null
  order by s.id;
$$;

create or replace function private.seo_site_reads(p_site_id uuid, p_provider text, p_property text, p_domain text) returns boolean
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform 1 from public.seo_sites s
  where s.id = p_site_id and s.domain = p_domain
    and case p_provider when 'search_console' then s.gsc_property when 'ga4' then s.ga4_property_id end = p_property
  for share;
  return found;
end $$;

-- p_rows, by kind (made by sync-seo/seo.ts, one array of at most 500):
--   day       date, and clicks, impressions, position (search_console) or sessions, key_events (ga4)
--   keyword   keyword, position, checked_on: the last of the 7 days it is the average of (search_console)
-- Answers how many rows were written: rows that are the same as before are not counted.
create or replace function public.seo_sync_write(p_site_id uuid, p_provider text, p_property text, p_domain text, p_rows jsonb) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int;
  v_written int := 0;
begin
  if p_provider is null or p_provider not in ('search_console', 'ga4') or p_rows is null or jsonb_typeof(p_rows) <> 'array'
     or jsonb_array_length(p_rows) > 500 then
    raise exception using errcode = '22023', message = 'seo_sync_write: search_console or ga4, and at most 500 rows';
  end if;
  if not private.seo_site_reads(p_site_id, p_provider, p_property, p_domain) then
    return 0;
  end if;

  if p_provider = 'search_console' then
    insert into public.seo_metrics_daily as m (site_id, date, clicks, impressions, avg_position)
    select distinct on ((r ->> 'date')::date) p_site_id, (r ->> 'date')::date, (r ->> 'clicks')::bigint, (r ->> 'impressions')::bigint,
           (r ->> 'position')::numeric(6,2)
    from jsonb_array_elements(p_rows) r where r ->> 'kind' = 'day'
    order by (r ->> 'date')::date
    on conflict (site_id, date) do update
    set clicks = excluded.clicks, impressions = excluded.impressions, avg_position = excluded.avg_position
    where (m.clicks, m.impressions, m.avg_position) is distinct from (excluded.clicks, excluded.impressions, excluded.avg_position);
    get diagnostics n = row_count;
    v_written := n;

    update public.seo_keywords k
    set current_position = x.position, last_checked_on = x.checked_on, updated_at = now()
    from (select distinct on (r ->> 'keyword') r ->> 'keyword' as keyword, (r ->> 'position')::numeric(6,2) as position, (r ->> 'checked_on')::date as checked_on
          from jsonb_array_elements(p_rows) r where r ->> 'kind' = 'keyword' order by r ->> 'keyword') x
    where k.site_id = p_site_id and k.keyword = x.keyword
      and (k.current_position, k.last_checked_on) is distinct from (x.position, x.checked_on);
    get diagnostics n = row_count;
    return v_written + n;
  end if;

  insert into public.seo_metrics_daily as m (site_id, date, organic_sessions, organic_conversions)
  select distinct on ((r ->> 'date')::date) p_site_id, (r ->> 'date')::date, (r ->> 'sessions')::bigint, (r ->> 'key_events')::numeric
  from jsonb_array_elements(p_rows) r where r ->> 'kind' = 'day'
  order by (r ->> 'date')::date
  on conflict (site_id, date) do update
  set organic_sessions = excluded.organic_sessions, organic_conversions = excluded.organic_conversions
  where (m.organic_sessions, m.organic_conversions) is distinct from (excluded.organic_sessions, excluded.organic_conversions);
  get diagnostics n = row_count;
  return n;
end $$;

-- p_error null: this source of the site was read to its end, and holds every change up to p_read_to (not now(): the
-- site can have been begun by an earlier run). Else a short code; what was read before stays.
-- The time moves by 50 minutes or more, because the table is audited (as sync_finish does).
create or replace function public.seo_sync_done(p_site_id uuid, p_provider text, p_property text, p_domain text,
                                                p_read_to timestamptz, p_error text default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_error text := private.sync_error_code(null, p_error);
  v_read_to timestamptz := case when p_error is null then least(p_read_to, now()) end;
  v_last date;
begin
  if not private.seo_site_reads(p_site_id, p_provider, p_property, p_domain) then
    return;
  end if;
  if p_provider = 'search_console' then
    update public.seo_sites s
    set gsc_error = v_error, gsc_synced_at = greatest(s.gsc_synced_at, v_read_to), updated_at = now()
    where s.id = p_site_id and (s.gsc_error is distinct from v_error or coalesce(s.gsc_synced_at, '-infinity') < v_read_to - interval '50 minutes');
    -- Search Console sends no row for a search that did not show the website. A position older than a week before the
    -- last search day is not where the website is now (SEO-04 must not count it): emptied, and last_checked_on
    -- keeps when it was last found. The last search day itself stops when nothing is found any more, so it is
    -- taken as at most 5 days before this read (final days are 2 to 3 days old).
    if v_read_to is not null then
      select greatest(max(m.date), work.local_date(v_read_to) - 5) into v_last
      from public.seo_metrics_daily m where m.site_id = p_site_id and m.clicks is not null;
      update public.seo_keywords k set current_position = null, updated_at = now()
      where k.site_id = p_site_id and k.current_position is not null and k.last_checked_on < v_last - 7;
    end if;
  else
    update public.seo_sites s
    set ga4_error = v_error, ga4_synced_at = greatest(s.ga4_synced_at, v_read_to), updated_at = now()
    where s.id = p_site_id and (s.ga4_error is distinct from v_error or coalesce(s.ga4_synced_at, '-infinity') < v_read_to - interval '50 minutes');
  end if;
end $$;

comment on function public.seo_sync_targets(text) is 'P3-T06 SEO sync: the sites with a property of this provider, and their tracked keywords. service_role only.';
comment on function public.seo_sync_write(uuid, text, text, text, jsonb) is 'P3-T06 SEO sync: one page of days or keyword positions of one site, on the natural keys. service_role only.';
comment on function public.seo_sync_done(uuid, text, text, text, timestamptz, text) is 'P3-T06 SEO sync: up to when a source of a site was read, and its last error; empties positions of keywords not found lately. service_role only.';

revoke all on function private.seo_site_reads(uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.seo_sync_targets(text), public.seo_sync_write(uuid, text, text, text, jsonb),
  public.seo_sync_done(uuid, text, text, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.seo_sync_targets(text), public.seo_sync_write(uuid, text, text, text, jsonb),
  public.seo_sync_done(uuid, text, text, text, timestamptz, text) to service_role;

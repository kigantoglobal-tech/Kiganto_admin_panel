-- P3-T05 (3 of 4): what sync-social writes (docs/08 "Instagram and Facebook Pages", "YouTube", "LinkedIn"). Called by
-- the edge function with the service role only. No policy and no grant on a table changes.
--
--   social_sync_targets        the accounts the team entered, of brands that have not left. The sync never makes one.
--   social_sync_write          one page of rows of one account, on the natural keys: the same page twice is the same
--                              data. A figure the platform did not send leaves the stored one as it is; it is never 0.
--   social_sync_done           one account's freshness, health and last error, or what could not be read of it
--   social_sync_token_refused  the connection's token is refused: every account that worked shows it
--
-- social_accounts and content_items are audited, so a row that did not change is not written.
create or replace function private.social_platforms(p_provider text) returns public.social_platform[]
  language sql immutable set search_path = public, pg_temp as $$
  select (case p_provider when 'meta' then '{instagram,facebook}' when 'youtube' then '{youtube}' when 'linkedin' then '{linkedin}' else '{}' end)::public.social_platform[];
$$;

-- is_new: never read to its end, so the first read goes back further. Not judged by the days that are stored: a read
-- that failed half way may have written some.
-- awaited: never read, and the platform may not have given us access yet.
create or replace function public.social_sync_targets(p_provider text)
  returns table (social_account_id uuid, platform text, handle text, external_id text, is_new boolean, awaited boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select a.id, a.platform::text, private.social_handle_key(a.handle), a.external_id, a.last_synced_at is null,
         a.last_synced_at is null and coalesce(a.connection_status, 'request_sent') = 'request_sent'
  from public.social_accounts a join public.brands b on b.id = a.brand_id
  where a.platform = any (private.social_platforms(p_provider)) and b.status <> 'churned'
  order by a.id;
$$;

-- p_rows, by kind (made by sync-social/, one array of at most 500):
--   profile  id (the platform's), handle (as the platform has it now)
--   day      date, followers, reach, impressions, engagements, saves, shares, link_clicks
--   post     id, url, published_at, views, reach, engagements
-- A post is matched to the calendar by the link a person recorded; a post nobody recorded is not brought in.
-- Answers how many rows were written: rows that are the same as before are not counted.
create or replace function public.social_sync_write(p_social_account_id uuid, p_rows jsonb) returns int
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  n int;
  v_written int := 0;
begin
  perform 1 from public.social_accounts a where a.id = p_social_account_id;
  if not found or p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception using errcode = '22023', message = 'social_sync_write: an entered account and at most 500 rows are needed';
  end if;

  -- The id is found once and stays; a profile that was renamed brings its new handle, unless another row has it.
  update public.social_accounts a
  set external_id = coalesce(a.external_id, x.id), connection_status = 'connected',
      handle = case when x.moved then x.handle else a.handle end, updated_at = now()
  from (select r ->> 'id' as id, r ->> 'handle' as handle,
               coalesce(e.external_id = r ->> 'id' and private.social_handle_key(r ->> 'handle') <> private.social_handle_key(e.handle)
                        and not exists (select 1 from public.social_accounts o where o.id <> e.id and o.platform = e.platform
                                          and private.social_handle_key(o.handle) = private.social_handle_key(r ->> 'handle')), false) as moved
        from jsonb_array_elements(p_rows) r cross join public.social_accounts e
        where r ->> 'kind' = 'profile' and r ->> 'id' is not null and e.id = p_social_account_id limit 1) x
  where a.id = p_social_account_id and (a.external_id is null or a.connection_status is distinct from 'connected' or x.moved);
  get diagnostics n = row_count;
  v_written := v_written + n;

  insert into public.social_metrics_daily as m (social_account_id, date, followers, reach, impressions, engagements, saves, shares, link_clicks)
  select distinct on (x.date) p_social_account_id, x.date, x.followers, x.reach, x.impressions, x.engagements, x.saves, x.shares, x.link_clicks
  from jsonb_array_elements(p_rows) r
  cross join lateral jsonb_to_record(r) as x (date date, followers bigint, reach bigint, impressions bigint, engagements bigint,
                                              saves bigint, shares bigint, link_clicks bigint)
  where r ->> 'kind' = 'day'
    and coalesce(x.followers, x.reach, x.impressions, x.engagements, x.saves, x.shares, x.link_clicks) is not null
  order by x.date
  on conflict (social_account_id, date) do update
  set followers = coalesce(excluded.followers, m.followers), reach = coalesce(excluded.reach, m.reach),
      impressions = coalesce(excluded.impressions, m.impressions), engagements = coalesce(excluded.engagements, m.engagements),
      saves = coalesce(excluded.saves, m.saves), shares = coalesce(excluded.shares, m.shares),
      link_clicks = coalesce(excluded.link_clicks, m.link_clicks)
  where (m.followers, m.reach, m.impressions, m.engagements, m.saves, m.shares, m.link_clicks)
    is distinct from (coalesce(excluded.followers, m.followers), coalesce(excluded.reach, m.reach), coalesce(excluded.impressions, m.impressions),
                      coalesce(excluded.engagements, m.engagements), coalesce(excluded.saves, m.saves), coalesce(excluded.shares, m.shares),
                      coalesce(excluded.link_clicks, m.link_clicks));
  get diagnostics n = row_count;
  v_written := v_written + n;

  -- Facebook's own id of a post is <page>_<post>; the second part is the number in some of its links.
  update public.content_items c
  set external_post_id = x.id, published_at = coalesce(x.published_at, c.published_at), views = coalesce(x.views, c.views),
      reach = coalesce(x.reach, c.reach), engagements = coalesce(x.engagements, c.engagements), updated_at = now()
  from (
    select p.*, (select i.id from public.content_items i
                 where i.social_account_id = p_social_account_id and i.published_url is not null and i.status <> 'cancelled'
                   and (i.external_post_id = p.id
                        or (i.external_post_id is null
                            and private.social_post_key(i.published_url) in (private.social_post_key(p.url), 'fb:' || nullif(split_part(p.id, '_', 2), ''))))
                 order by i.external_post_id nulls last, i.created_at, i.id limit 1) as item_id
    from (select distinct on (y.id) y.* from jsonb_array_elements(p_rows) r
          cross join lateral jsonb_to_record(r) as y (id text, url text, published_at timestamptz, views bigint, reach bigint, engagements bigint)
          where r ->> 'kind' = 'post' and y.id is not null order by y.id) p
  ) x
  where c.id = x.item_id
    and (c.external_post_id, c.published_at, c.views, c.reach, c.engagements)
      is distinct from (x.id, coalesce(x.published_at, c.published_at), coalesce(x.views, c.views), coalesce(x.reach, c.reach), coalesce(x.engagements, c.engagements));
  get diagnostics n = row_count;
  return v_written + n;
end $$;

-- p_error null: the account was read to its end and holds every change up to p_read_to (not now(): a long account can
-- have been begun earlier). Else a short code, and p_status when we have no access to it. An account that was never
-- read stays request_sent: its access is still awaited, not lost.
-- p_note: read to its end, but without a figure that the platform does not give any more. It stands in last_error, so it
-- is seen, and the account counts as read.
create or replace function public.social_sync_done(p_social_account_id uuid, p_read_to timestamptz, p_error text default null,
                                                   p_status text default null, p_note text default null) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  with x as (
    select a.id,
      case when p_error is null then greatest(a.last_synced_at, least(p_read_to, now())) else a.last_synced_at end as synced,
      private.sync_error_code(null, coalesce(p_error, p_note)) as error,
      case when p_error is null then 'connected'
           when p_status is null or (coalesce(a.connection_status, 'request_sent') = 'request_sent' and a.last_synced_at is null) then a.connection_status
           else p_status::public.connection_status end as status
    from public.social_accounts a where a.id = p_social_account_id
  )
  update public.social_accounts a
  set last_synced_at = x.synced, last_error = x.error, connection_status = x.status, updated_at = now()
  from x
  where a.id = x.id
    and ((a.last_error, a.connection_status) is distinct from (x.error, x.status)
         or coalesce(a.last_synced_at, '-infinity') < x.synced - interval '50 minutes');
$$;

create or replace function public.social_sync_token_refused(p_provider text, p_error text) returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  update public.social_accounts a
  set connection_status = 'token_expired', last_error = private.sync_error_code(null, p_error), updated_at = now()
  where a.platform = any (private.social_platforms(p_provider)) and a.connection_status = 'connected';
$$;

comment on function private.social_platforms(text) is 'P3-T05: the social platforms one connection reads.';
comment on function public.social_sync_targets(text) is 'P3-T05 social sync: the social accounts of a provider that the team entered. service_role only.';
comment on function public.social_sync_write(uuid, jsonb) is 'P3-T05 social sync: one page of an account''s profile, days and posts, on the natural keys. service_role only.';
comment on function public.social_sync_done(uuid, timestamptz, text, text, text) is 'P3-T05 social sync: an account''s freshness, health and last error after its turn. service_role only.';
comment on function public.social_sync_token_refused(text, text) is 'P3-T05 social sync: marks the accounts of a provider token_expired. service_role only.';

revoke all on function private.social_platforms(text) from public, anon, authenticated, service_role;
revoke all on function public.social_sync_targets(text), public.social_sync_write(uuid, jsonb),
  public.social_sync_done(uuid, timestamptz, text, text, text), public.social_sync_token_refused(text, text) from public, anon, authenticated;
grant execute on function public.social_sync_targets(text), public.social_sync_write(uuid, jsonb),
  public.social_sync_done(uuid, timestamptz, text, text, text), public.social_sync_token_refused(text, text) to service_role;
